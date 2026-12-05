use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub drive: String,
    pub total: u64,
    pub free: u64,
    pub used_percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickAccessItem {
    pub name: String,
    pub path: String,
    pub icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultStatus {
    pub is_video_default: bool,
    pub is_photo_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterDefaultResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub registered_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickLookResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

const VIDEO_EXTENSIONS: &[&str] = &[
    ".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v", ".ts", ".wmv", ".flv", ".m2ts", ".mpg",
    ".mpeg", ".3gp",
];

const PHOTO_EXTENSIONS: &[&str] = &[
    ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg", ".ico", ".avif", ".tiff", ".tif",
    ".cr2", ".cr3", ".nef", ".arw", ".dng", ".raf", ".raw",
];

#[cfg(windows)]
pub fn get_drives() -> Vec<String> {
    use windows::Win32::Storage::FileSystem::GetLogicalDrives;
    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();
    for i in 0..26u8 {
        if (mask & (1 << i)) != 0 {
            let letter = (b'A' + i) as char;
            drives.push(format!("{}:\\", letter));
        }
    }
    drives
}

#[cfg(not(windows))]
pub fn get_drives() -> Vec<String> {
    vec!["/".to_string()]
}

#[cfg(windows)]
pub fn get_drives_with_space() -> Vec<DriveInfo> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    get_drives()
        .into_iter()
        .filter_map(|drive| {
            let wide: Vec<u16> = std::ffi::OsStr::new(&drive)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let mut free_avail = 0u64;
            let mut total_bytes = 0u64;
            let mut total_free = 0u64;
            let ok = unsafe {
                GetDiskFreeSpaceExW(
                    PCWSTR(wide.as_ptr()),
                    Some(&mut free_avail),
                    Some(&mut total_bytes),
                    Some(&mut total_free),
                )
            }
            .is_ok();
            if !ok || total_bytes == 0 {
                return None;
            }
            let used = total_bytes.saturating_sub(total_free);
            let used_percent = ((used as f64 / total_bytes as f64) * 1000.0).round() / 10.0;
            Some(DriveInfo {
                drive,
                total: total_bytes,
                free: total_free,
                used_percent,
            })
        })
        .collect()
}

#[cfg(not(windows))]
pub fn get_drives_with_space() -> Vec<DriveInfo> {
    vec![]
}

pub fn get_quick_access() -> Vec<QuickAccessItem> {
    let mut items = Vec::new();
    let candidates: Vec<(&str, Option<PathBuf>, &str)> = vec![
        ("Desktop", dirs::desktop_dir(), "desktop"),
        ("Downloads", dirs::download_dir(), "downloads"),
        ("Pictures", dirs::picture_dir(), "pictures"),
        ("Videos", dirs::video_dir(), "videos"),
        ("Documents", dirs::document_dir(), "documents"),
        ("Home", dirs::home_dir(), "home"),
    ];
    for (name, path_opt, icon) in candidates {
        if let Some(p) = path_opt {
            if p.exists() {
                items.push(QuickAccessItem {
                    name: name.to_string(),
                    path: p.to_string_lossy().into_owned(),
                    icon: icon.to_string(),
                });
            }
        }
    }
    items
}

pub fn open_in_explorer(file_path: &str) -> bool {
    #[cfg(windows)]
    {
        let p = Path::new(file_path);
        if p.is_dir() {
            return Command::new("explorer.exe").arg(file_path).spawn().is_ok();
        }
        return Command::new("explorer.exe")
            .arg(format!("/select,{}", file_path))
            .spawn()
            .is_ok();
    }
    #[cfg(not(windows))]
    {
        let _ = file_path;
        false
    }
}

pub fn open_external(target: &str) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        return Command::new("cmd")
            .args(["/C", "start", "", target])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok();
    }
    #[cfg(not(windows))]
    {
        let _ = target;
        false
    }
}

pub fn open_windows_default_apps_settings() -> bool {
    open_external("ms-settings:defaultapps")
}

#[cfg(windows)]
fn run_reg(args: &[&str]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let output = Command::new("reg.exe")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).into_owned())
    }
}

pub fn register_default_viewer(categories: &[String]) -> RegisterDefaultResult {
    #[cfg(not(windows))]
    {
        let _ = categories;
        return RegisterDefaultResult {
            ok: true,
            registered_count: Some(0),
            total: Some(0),
            error: None,
        };
    }

    #[cfg(windows)]
    {
        let exe_path = std::env::current_exe()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        let open_cmd = format!("\"{}\" \"%1\"", exe_path);
        let icon_spec = format!("\"{}\",0", exe_path);

        let mut exts: Vec<(&str, &str)> = Vec::new();
        if categories.iter().any(|c| c == "videos") {
            for e in VIDEO_EXTENSIONS {
                exts.push((e, "video"));
            }
            let vid_prog = "MediaViewStudio.Video";
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}", vid_prog), "/ve", "/d", "MediaView Studio Video File", "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}\\DefaultIcon", vid_prog), "/ve", "/d", &icon_spec, "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}\\shell\\open\\command", vid_prog), "/ve", "/d", &open_cmd, "/f"]);
        }
        if categories.iter().any(|c| c == "photos") {
            for e in PHOTO_EXTENSIONS {
                exts.push((e, "photo"));
            }
            let img_prog = "MediaViewStudio.Image";
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}", img_prog), "/ve", "/d", "MediaView Studio Image File", "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}\\DefaultIcon", img_prog), "/ve", "/d", &icon_spec, "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}\\shell\\open\\command", img_prog), "/ve", "/d", &open_cmd, "/f"]);
        }

        let mut registered = 0usize;
        for (ext, kind) in &exts {
            let prog_id = if *kind == "video" {
                "MediaViewStudio.Video"
            } else {
                "MediaViewStudio.Image"
            };
            let mime = format!("{}/{}", if *kind == "video" { "video" } else { "image" }, ext.trim_start_matches('.'));
            let r1 = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}", ext), "/ve", "/d", prog_id, "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}", ext), "/v", "PerceivedType", "/d", kind, "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}", ext), "/v", "Content Type", "/d", &mime, "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Classes\\{}\\OpenWithProgids", ext), "/v", prog_id, "/d", "", "/f"]);
            let _ = run_reg(&["add", &format!("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{}\\OpenWithProgids", ext), "/v", prog_id, "/d", "", "/f"]);
            let _ = run_reg(&["add", "HKCU\\Software\\MediaViewStudio\\Capabilities\\FileAssociations", "/v", ext, "/d", prog_id, "/f"]);
            if r1.is_ok() {
                registered += 1;
            }
        }

        let _ = run_reg(&["add", "HKCU\\Software\\MediaViewStudio\\Capabilities", "/v", "ApplicationDescription", "/d", "Universal Photo, Video & Media Asset Viewer for Anything Apps", "/f"]);
        let _ = run_reg(&["add", "HKCU\\Software\\MediaViewStudio\\Capabilities", "/v", "ApplicationName", "/d", "MediaView Studio", "/f"]);
        let _ = run_reg(&["add", "HKCU\\Software\\RegisteredApplications", "/v", "MediaView Studio", "/d", "Software\\MediaViewStudio\\Capabilities", "/f"]);
        let _ = Command::new("ie4uinit.exe").arg("-show").spawn();

        RegisterDefaultResult {
            ok: true,
            registered_count: Some(registered),
            total: Some(exts.len()),
            error: None,
        }
    }
}

pub fn check_default_status() -> DefaultStatus {
    #[cfg(windows)]
    {
        let is_video_default = run_reg(&["query", "HKCU\\Software\\Classes\\.mp4", "/ve"])
            .map(|s| s.contains("MediaViewStudio.Video"))
            .unwrap_or(false);
        let is_photo_default = run_reg(&["query", "HKCU\\Software\\Classes\\.jpg", "/ve"])
            .map(|s| s.contains("MediaViewStudio.Image"))
            .unwrap_or(false);
        DefaultStatus {
            is_video_default,
            is_photo_default,
        }
    }
    #[cfg(not(windows))]
    {
        DefaultStatus {
            is_video_default: false,
            is_photo_default: false,
        }
    }
}

pub fn unregister_default_viewer() -> RegisterDefaultResult {
    #[cfg(windows)]
    {
        for ext in VIDEO_EXTENSIONS.iter().chain(PHOTO_EXTENSIONS.iter()) {
            let _ = run_reg(&["delete", &format!("HKCU\\Software\\Classes\\{}", ext), "/f"]);
            let _ = run_reg(&["delete", &format!("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{}\\OpenWithProgids", ext), "/v", "MediaViewStudio.Video", "/f"]);
            let _ = run_reg(&["delete", &format!("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{}\\OpenWithProgids", ext), "/v", "MediaViewStudio.Image", "/f"]);
        }
        let _ = run_reg(&["delete", "HKCU\\Software\\Classes\\MediaViewStudio.Video", "/f"]);
        let _ = run_reg(&["delete", "HKCU\\Software\\Classes\\MediaViewStudio.Image", "/f"]);
        let _ = run_reg(&["delete", "HKCU\\Software\\MediaViewStudio", "/f"]);
        let _ = run_reg(&["delete", "HKCU\\Software\\RegisteredApplications", "/v", "MediaView Studio", "/f"]);
        let _ = Command::new("ie4uinit.exe").arg("-show").spawn();
    }
    RegisterDefaultResult {
        ok: true,
        registered_count: None,
        total: None,
        error: None,
    }
}

fn find_quick_look_exe() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local).join("Programs").join("QuickLook").join("QuickLook.exe"));
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        candidates.push(PathBuf::from(pf).join("QuickLook").join("QuickLook.exe"));
    }
    if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
        candidates.push(PathBuf::from(pf86).join("QuickLook").join("QuickLook.exe"));
    }
    candidates.into_iter().find(|p| p.exists())
}

pub fn is_quick_look_available() -> bool {
    find_quick_look_exe().is_some()
}

pub fn invoke_quick_look(file_path: &str) -> QuickLookResult {
    #[cfg(windows)]
    {
        if let Some(exe) = find_quick_look_exe() {
            if Command::new(exe).arg(file_path).spawn().is_ok() {
                return QuickLookResult {
                    ok: true,
                    method: Some("exe".into()),
                    error: None,
                };
            }
        }
    }
    QuickLookResult {
        ok: false,
        method: None,
        error: Some("QuickLook is not installed or running".into()),
    }
}
