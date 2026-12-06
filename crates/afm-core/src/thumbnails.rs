use crate::db::{AfmDb, ThumbnailCacheEntry};
use base64::Engine;
use fast_image_resize as fr;
use image::ImageReader;
use rayon::ThreadPool;
use rayon::ThreadPoolBuilder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoMetadataResult {
    pub ok: bool,
    pub duration: f64,
    pub thumb: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailReadyPayload {
    pub file_path: String,
    pub thumb_path: String,
}

pub fn find_media_tool(name: &str) -> String {
    let exe_name = if cfg!(windows) {
        format!("{}.exe", name)
    } else {
        name.to_string()
    };
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("tools").join(&exe_name));
            candidates.push(dir.join("resources").join("tools").join(&exe_name));
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let local_pb = PathBuf::from(local);
        candidates.push(local_pb.join("Microsoft").join("WinGet").join("Links").join(&exe_name));
        candidates.push(local_pb.join("Programs").join("One Tap").join("resources").join("tools").join(&exe_name));
        candidates.push(local_pb.join("Programs").join("One Tap").join("tools").join(&exe_name));
    }
    for c in candidates {
        if c.exists() {
            return c.to_string_lossy().into_owned();
        }
    }
    name.to_string()
}

static THUMB_POOL: OnceLock<ThreadPool> = OnceLock::new();

pub fn thumb_pool() -> &'static ThreadPool {
    THUMB_POOL.get_or_init(|| {
        let cpus = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        let workers = (cpus / 2).max(2);
        ThreadPoolBuilder::new()
            .num_threads(workers)
            .thread_name(|i| format!("afm-thumb-{}", i))
            .build()
            .expect("Failed to build thumbnail rayon pool")
    })
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn hash_path(file_path: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(file_path.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

fn thumbs_dir(db: &AfmDb) -> PathBuf {
    let dir = db.app_data_dir.join("thumbs");
    let _ = fs::create_dir_all(&dir);
    dir
}

/// Fast pure-Rust MP4/MOV `mvhd` atom duration reader (~0.1ms).
pub fn read_fast_mp4_duration(file_path: &str) -> Option<f64> {
    let mut file = File::open(file_path).ok()?;
    let file_len = file.metadata().ok()?.len();
    let mut pos: u64 = 0;
    let mut header = [0u8; 8];

    while pos + 8 <= file_len {
        file.seek(SeekFrom::Start(pos)).ok()?;
        if file.read_exact(&mut header).is_err() {
            break;
        }
        let mut size = u32::from_be_bytes([header[0], header[1], header[2], header[3]]) as u64;
        let box_type = &header[4..8];

        let mut header_size = 8u64;
        if size == 1 {
            let mut ext = [0u8; 8];
            if file.read_exact(&mut ext).is_err() {
                break;
            }
            size = u64::from_be_bytes(ext);
            header_size = 16;
        } else if size == 0 {
            size = file_len - pos;
        }

        if size < header_size {
            break;
        }

        if box_type == b"moov" {
            return scan_moov_for_mvhd(&mut file, pos + header_size, pos + size);
        }
        pos = pos.saturating_add(size);
    }
    None
}

fn scan_moov_for_mvhd(file: &mut File, start: u64, end: u64) -> Option<f64> {
    let mut pos = start;
    let mut header = [0u8; 8];
    while pos + 8 <= end {
        file.seek(SeekFrom::Start(pos)).ok()?;
        if file.read_exact(&mut header).is_err() {
            break;
        }
        let size = u32::from_be_bytes([header[0], header[1], header[2], header[3]]) as u64;
        if size < 8 {
            break;
        }
        if &header[4..8] == b"mvhd" {
            let mut buf = [0u8; 32];
            file.read_exact(&mut buf).ok()?;
            let version = buf[0];
            if version == 0 {
                let timescale = u32::from_be_bytes([buf[12], buf[13], buf[14], buf[15]]) as f64;
                let duration = u32::from_be_bytes([buf[16], buf[17], buf[18], buf[19]]) as f64;
                if timescale > 0.0 {
                    return Some(duration / timescale);
                }
            } else if version == 1 {
                let timescale = u32::from_be_bytes([buf[20], buf[21], buf[22], buf[23]]) as f64;
                let duration = u64::from_be_bytes([
                    buf[24], buf[25], buf[26], buf[27], buf[28], buf[29], buf[30], buf[31],
                ]) as f64;
                if timescale > 0.0 {
                    return Some(duration / timescale);
                }
            }
            return None;
        }
        pos = pos.saturating_add(size);
    }
    None
}

pub fn get_video_duration(file_path: &str) -> f64 {
    if let Some(d) = read_fast_mp4_duration(file_path) {
        return d;
    }
    // Fallback to ffprobe if installed
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;
    let mut cmd = Command::new(find_media_tool("ffprobe"));
    cmd.args([
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        file_path,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    if let Ok(out) = cmd.output() {
        if out.status.success() {
            if let Ok(s) = String::from_utf8(out.stdout) {
                if let Ok(d) = s.trim().parse::<f64>() {
                    return d;
                }
            }
        }
    }
    0.0
}

fn resolve_url_icon_path(file_path: &str) -> Option<String> {
    let text = fs::read_to_string(file_path).ok()?;
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("IconFile=").or_else(|| trimmed.strip_prefix("iconfile=")) {
            let clean = rest.trim().trim_matches('"');
            if !clean.is_empty() && Path::new(clean).exists() {
                return Some(clean.to_string());
            }
        }
    }
    None
}

#[cfg(windows)]
fn extract_windows_shell_icon(file_path: &str, ext: &str) -> Option<image::DynamicImage> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::UI::Shell::{
        SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_ICONLOCATION, SHGFI_LARGEICON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        DestroyIcon, GetIconInfo, PrivateExtractIconsW, HICON, ICONINFO,
    };

    let target_path = if ext == "url" {
        resolve_url_icon_path(file_path).unwrap_or_else(|| file_path.to_string())
    } else {
        file_path.to_string()
    };

    if ext == "ico" || target_path.to_lowercase().ends_with(".ico") {
        if let Ok(img) = ImageReader::open(&target_path)
            .and_then(|r| r.with_guessed_format())
            .map_err(|_| ())
            .and_then(|r| r.decode().map_err(|_| ()))
        {
            return Some(img);
        }
    }

    let wide: Vec<u16> = std::ffi::OsStr::new(&target_path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let to_fixed_260 = |src: &[u16]| -> [u16; 260] {
        let mut buf = [0u16; 260];
        let n = src.len().min(259);
        buf[..n].copy_from_slice(&src[..n]);
        buf
    };

    // Try high-res 128x128 icon extraction first via PrivateExtractIconsW
    let mut hicon = HICON::default();
    let mut icon_id = 0u32;
    let wide_260 = to_fixed_260(&wide);
    let extracted = unsafe {
        PrivateExtractIconsW(
            &wide_260,
            0,
            128,
            128,
            Some(std::slice::from_mut(&mut hicon)),
            Some(&mut icon_id as *mut u32),
            0,
        )
    };

    if extracted == 0 || hicon.is_invalid() {
        // Resolve icon location for .lnk / .url via SHGetFileInfoW
        let mut loc_sfi = SHFILEINFOW::default();
        let loc_ok = unsafe {
            SHGetFileInfoW(
                PCWSTR(wide.as_ptr()),
                windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL,
                Some(&mut loc_sfi),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICONLOCATION,
            )
        };
        if loc_ok != 0 {
            let loc_len = loc_sfi.szDisplayName.iter().position(|&c| c == 0).unwrap_or(0);
            if loc_len > 0 {
                let loc_260 = to_fixed_260(&loc_sfi.szDisplayName[..loc_len]);
                let _ = unsafe {
                    PrivateExtractIconsW(
                        &loc_260,
                        loc_sfi.iIcon.max(0),
                        128,
                        128,
                        Some(std::slice::from_mut(&mut hicon)),
                        Some(&mut icon_id as *mut u32),
                        0,
                    )
                };
            }
        }
    }

    if hicon.is_invalid() {
        let mut sfi = SHFILEINFOW::default();
        let res = unsafe {
            SHGetFileInfoW(
                PCWSTR(wide.as_ptr()),
                windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL,
                Some(&mut sfi),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_LARGEICON,
            )
        };
        if res == 0 || sfi.hIcon.is_invalid() {
            return None;
        }
        hicon = sfi.hIcon;
    }
    let mut icon_info = ICONINFO::default();
    if unsafe { GetIconInfo(hicon, &mut icon_info) }.is_err() {
        unsafe { let _ = DestroyIcon(hicon); };
        return None;
    }

    let hbm = if !icon_info.hbmColor.is_invalid() {
        icon_info.hbmColor
    } else {
        icon_info.hbmMask
    };

    let mut bmp = BITMAP::default();
    let got_obj = unsafe { GetObjectW(hbm, std::mem::size_of::<BITMAP>() as i32, Some(&mut bmp as *mut _ as *mut _)) };
    let out = if got_obj > 0 && bmp.bmWidth > 0 && bmp.bmHeight > 0 {
        let w = bmp.bmWidth as u32;
        let h = bmp.bmHeight as u32;
        let mut bi = BITMAPINFO::default();
        bi.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w as i32,
            biHeight: -(h as i32), // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        };
        let mut bgra = vec![0u8; (w * h * 4) as usize];
        let hdc = unsafe { CreateCompatibleDC(None) };
        let scan_lines = unsafe {
            GetDIBits(
                hdc,
                hbm,
                0,
                h,
                Some(bgra.as_mut_ptr() as *mut _),
                &mut bi,
                DIB_RGB_COLORS,
            )
        };
        unsafe { let _ = DeleteDC(hdc); };
        if scan_lines > 0 {
            for px in bgra.chunks_exact_mut(4) {
                px.swap(0, 2); // BGRA -> RGBA
            }
            image::RgbaImage::from_raw(w, h, bgra).map(image::DynamicImage::ImageRgba8)
        } else {
            None
        }
    } else {
        None
    };

    unsafe {
        if !icon_info.hbmColor.is_invalid() {
            let _ = DeleteObject(icon_info.hbmColor);
        }
        if !icon_info.hbmMask.is_invalid() {
            let _ = DeleteObject(icon_info.hbmMask);
        }
        let _ = DestroyIcon(hicon);
    }

    out
}

#[cfg(not(windows))]
fn extract_windows_shell_icon(_file_path: &str, _ext: &str) -> Option<image::DynamicImage> {
    None
}

pub fn generate_image_thumbnail(db: &AfmDb, file_path: &str, max_dim: u32) -> Option<String> {
    let path = Path::new(file_path);
    let meta = fs::metadata(path).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let file_size = meta.len() as i64;

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    let is_icon_file = matches!(ext.as_str(), "exe" | "lnk" | "url" | "ico");

    if let Ok(Some(cached)) = db.get_thumbnail_cache(file_path) {
        let icon_needs_hd = is_icon_file && cached.width.unwrap_or(0) <= 48;
        if !icon_needs_hd
            && cached.mtime == mtime
            && cached.file_size == file_size
            && Path::new(&cached.thumb_path).exists()
        {
            return Some(cached.thumb_path);
        }
    }

    if matches!(ext.as_str(), "exe" | "lnk" | "url" | "ico") {
        if let Some(icon_img) = extract_windows_shell_icon(file_path, &ext) {
            let thumb_path = thumbs_dir(db).join(format!("{}.webp", hash_path(file_path)));
            if icon_img.save_with_format(&thumb_path, image::ImageFormat::WebP).is_ok() {
                let thumb_str = thumb_path.to_string_lossy().into_owned();
                let _ = db.upsert_thumbnail_cache(&ThumbnailCacheEntry {
                    file_path: file_path.to_string(),
                    mtime,
                    file_size,
                    thumb_path: thumb_str.clone(),
                    duration_sec: None,
                    width: Some(icon_img.width() as i64),
                    height: Some(icon_img.height() as i64),
                    last_used_at: now_millis(),
                });
                return Some(thumb_str);
            }
        }
        return None;
    }

    let img = if ext == "psd" || ext == "psb" {
        let bytes = fs::read(path).ok()?;
        let psd_doc = psd::Psd::from_bytes(&bytes).ok()?;
        let rgba = psd_doc.rgba();
        let buf = image::RgbaImage::from_raw(psd_doc.width(), psd_doc.height(), rgba)?;
        image::DynamicImage::ImageRgba8(buf)
    } else {
        ImageReader::open(path).ok()?.with_guessed_format().ok()?.decode().ok()?
    };
    let (w, h) = (img.width(), img.height());
    let (dst_w, dst_h) = if w <= max_dim && h <= max_dim {
        (w.max(1), h.max(1))
    } else if w >= h {
        let ratio = max_dim as f32 / w as f32;
        (max_dim, ((h as f32 * ratio).round() as u32).max(1))
    } else {
        let ratio = max_dim as f32 / h as f32;
        (((w as f32 * ratio).round() as u32).max(1), max_dim)
    };

    let rgba = img.to_rgba8();
    let src_image = fr::images::Image::from_vec_u8(
        w,
        h,
        rgba.into_raw(),
        fr::PixelType::U8x4,
    )
    .ok()?;
    let mut dst_image = fr::images::Image::new(dst_w, dst_h, fr::PixelType::U8x4);
    let mut resizer = fr::Resizer::new();
    resizer.resize(&src_image, &mut dst_image, None).ok()?;

    let out_rgba = image::RgbaImage::from_raw(dst_w, dst_h, dst_image.into_vec())?;
    let dyn_out = image::DynamicImage::ImageRgba8(out_rgba);

    let thumb_path = thumbs_dir(db).join(format!("{}.webp", hash_path(file_path)));
    dyn_out.save_with_format(&thumb_path, image::ImageFormat::WebP).ok()?;

    let thumb_str = thumb_path.to_string_lossy().into_owned();
    let _ = db.upsert_thumbnail_cache(&ThumbnailCacheEntry {
        file_path: file_path.to_string(),
        mtime,
        file_size,
        thumb_path: thumb_str.clone(),
        duration_sec: None,
        width: Some(w as i64),
        height: Some(h as i64),
        last_used_at: now_millis(),
    });

    Some(thumb_str)
}

pub fn get_video_metadata(db: &AfmDb, file_path: &str) -> VideoMetadataResult {
    let path = Path::new(file_path);
    let Ok(meta) = fs::metadata(path) else {
        return VideoMetadataResult {
            ok: false,
            duration: 0.0,
            thumb: String::new(),
            error: Some("Video file not found".into()),
        };
    };

    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let file_size = meta.len() as i64;

    if let Ok(Some(cached)) = db.get_thumbnail_cache(file_path) {
        if cached.mtime == mtime && cached.file_size == file_size && Path::new(&cached.thumb_path).exists() {
            if let Ok(bytes) = fs::read(&cached.thumb_path) {
                let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                return VideoMetadataResult {
                    ok: true,
                    duration: cached.duration_sec.unwrap_or(0.0),
                    thumb: format!("data:image/webp;base64,{}", b64),
                    error: None,
                };
            }
        }
    }

    let duration = get_video_duration(file_path);
    let seek_sec = if duration > 2.0 { duration * 0.1 } else { 0.0 };
    let thumb_path = thumbs_dir(db).join(format!("{}.webp", hash_path(file_path)));

    #[cfg(windows)]
    use std::os::windows::process::CommandExt;
    let mut cmd = Command::new(find_media_tool("ffmpeg"));
    cmd.args([
        "-y",
        "-ss",
        &format!("{:.2}", seek_sec),
        "-i",
        file_path,
        "-vframes",
        "1",
        "-vf",
        "scale=360:-1",
        &thumb_path.to_string_lossy(),
    ]);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let thumb_data_url = if cmd.output().map(|o| o.status.success()).unwrap_or(false) && thumb_path.exists() {
        let _ = db.upsert_thumbnail_cache(&ThumbnailCacheEntry {
            file_path: file_path.to_string(),
            mtime,
            file_size,
            thumb_path: thumb_path.to_string_lossy().into_owned(),
            duration_sec: Some(duration),
            width: None,
            height: None,
            last_used_at: now_millis(),
        });
        fs::read(&thumb_path)
            .ok()
            .map(|b| format!("data:image/webp;base64,{}", base64::engine::general_purpose::STANDARD.encode(&b)))
            .unwrap_or_default()
    } else {
        String::new()
    };

    VideoMetadataResult {
        ok: true,
        duration,
        thumb: thumb_data_url,
        error: None,
    }
}

pub fn get_thumbnails_batch(db: &AfmDb, paths: &[String]) -> Vec<(String, Option<String>)> {
    use rayon::prelude::*;
    thumb_pool().install(|| {
        paths
            .par_iter()
            .map(|p| (p.clone(), generate_image_thumbnail(db, p, 360)))
            .collect()
    })
}

pub fn process_thumbnails_stream(
    db: &AfmDb,
    paths: &[String],
    cancel: &tokio_util::sync::CancellationToken,
    on_ready: impl Fn(ThumbnailReadyPayload) + Send + Sync,
) {
    use rayon::prelude::*;
    thumb_pool().install(|| {
        paths.par_iter().for_each(|p| {
            if cancel.is_cancelled() {
                return;
            }
            if let Some(thumb_path) = generate_image_thumbnail(db, p, 360) {
                if !cancel.is_cancelled() {
                    on_ready(ThumbnailReadyPayload {
                        file_path: p.clone(),
                        thumb_path,
                    });
                }
            }
        });
    });
}
