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

    if let Ok(Some(cached)) = db.get_thumbnail_cache(file_path) {
        if cached.mtime == mtime && cached.file_size == file_size && Path::new(&cached.thumb_path).exists() {
            return Some(cached.thumb_path);
        }
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();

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
