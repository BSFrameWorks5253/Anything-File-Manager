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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OsClipboardFiles {
    pub paths: Vec<String>,
    pub operation: String, // "copy" | "move"
}

#[cfg(windows)]
pub fn set_os_clipboard_files(paths: &[String], is_cut: bool) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT};
    use windows::Win32::UI::Shell::DROPFILES;

    if paths.is_empty() {
        return false;
    }

    let mut wide_paths: Vec<u16> = Vec::new();
    for p in paths {
        wide_paths.extend(std::ffi::OsStr::new(p).encode_wide());
        wide_paths.push(0);
    }
    wide_paths.push(0); // double null terminator

    let drop_header_size = std::mem::size_of::<DROPFILES>();
    let total_bytes = drop_header_size + wide_paths.len() * 2;

    unsafe {
        if OpenClipboard(None).is_err() {
            return false;
        }
        let _ = EmptyClipboard();

        let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total_bytes) else {
            let _ = CloseClipboard();
            return false;
        };
        let ptr = GlobalLock(hmem) as *mut u8;
        if ptr.is_null() {
            let _ = CloseClipboard();
            return false;
        }

        let df = ptr as *mut DROPFILES;
        (*df).pFiles = drop_header_size as u32;
        (*df).fWide = true.into();
        std::ptr::copy_nonoverlapping(
            wide_paths.as_ptr() as *const u8,
            ptr.add(drop_header_size),
            wide_paths.len() * 2,
        );
        let _ = GlobalUnlock(hmem);

        const CF_HDROP_FMT: u32 = 15;
        let ok = SetClipboardData(CF_HDROP_FMT, HANDLE(hmem.0)).is_ok();

        // Set Preferred DropEffect (1 = COPY, 2 = MOVE)
        let fmt_name: Vec<u16> = "Preferred DropEffect\0".encode_utf16().collect();
        let drop_fmt = RegisterClipboardFormatW(PCWSTR(fmt_name.as_ptr()));
        if drop_fmt != 0 {
            if let Ok(heff) = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, 4) {
                let eptr = GlobalLock(heff) as *mut u32;
                if !eptr.is_null() {
                    *eptr = if is_cut { 2 } else { 1 };
                    let _ = GlobalUnlock(heff);
                    let _ = SetClipboardData(drop_fmt, HANDLE(heff.0));
                }
            }
        }

        let _ = CloseClipboard();
        ok
    }
}

#[cfg(not(windows))]
pub fn set_os_clipboard_files(_paths: &[String], _is_cut: bool) -> bool {
    false
}

#[cfg(windows)]
pub fn get_os_clipboard_files() -> OsClipboardFiles {
    use windows::core::PCWSTR;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        RegisterClipboardFormatW,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

    const CF_HDROP_FMT: u32 = 15;
    unsafe {
        if IsClipboardFormatAvailable(CF_HDROP_FMT).is_err() {
            return OsClipboardFiles {
                paths: vec![],
                operation: "copy".into(),
            };
        }
        if OpenClipboard(None).is_err() {
            return OsClipboardFiles {
                paths: vec![],
                operation: "copy".into(),
            };
        }

        let mut paths = Vec::new();
        if let Ok(handle) = GetClipboardData(CF_HDROP_FMT) {
            let hdrop = HDROP(handle.0);
            let count = DragQueryFileW(hdrop, 0xFFFF_FFFF, None);
            for i in 0..count {
                let len = DragQueryFileW(hdrop, i, None);
                if len > 0 {
                    let mut buf = vec![0u16; (len + 1) as usize];
                    let copied = DragQueryFileW(hdrop, i, Some(&mut buf));
                    if copied > 0 {
                        paths.push(String::from_utf16_lossy(&buf[..copied as usize]));
                    }
                }
            }
        }

        let mut operation = "copy".to_string();
        let fmt_name: Vec<u16> = "Preferred DropEffect\0".encode_utf16().collect();
        let drop_fmt = RegisterClipboardFormatW(PCWSTR(fmt_name.as_ptr()));
        if drop_fmt != 0 && IsClipboardFormatAvailable(drop_fmt).is_ok() {
            if let Ok(heff) = GetClipboardData(drop_fmt) {
                let ptr = GlobalLock(windows::Win32::Foundation::HGLOBAL(heff.0)) as *const u32;
                if !ptr.is_null() {
                    if (*ptr & 2) != 0 {
                        operation = "move".to_string();
                    }
                    let _ = GlobalUnlock(windows::Win32::Foundation::HGLOBAL(heff.0));
                }
            }
        }

        let _ = CloseClipboard();
        OsClipboardFiles { paths, operation }
    }
}

#[cfg(not(windows))]
pub fn get_os_clipboard_files() -> OsClipboardFiles {
    OsClipboardFiles {
        paths: vec![],
        operation: "copy".into(),
    }
}

pub fn open_with_dialog(file_path: &str) -> bool {
    #[cfg(windows)]
    {
        return Command::new("rundll32.exe")
            .args(["shell32.dll,OpenAs_RunDLL", file_path])
            .spawn()
            .is_ok();
    }
    #[cfg(not(windows))]
    {
        let _ = file_path;
        false
    }
}

pub fn open_recycle_bin() -> bool {
    #[cfg(windows)]
    {
        return Command::new("explorer.exe")
            .arg("shell:RecycleBinFolder")
            .spawn()
            .is_ok();
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn empty_recycle_bin() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        return Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", "Clear-RecycleBin -Force -ErrorAction SilentlyContinue"])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
    }
    #[cfg(not(windows))]
    {
        false
    }
}
