use afm_core::adobe::{
    self, PremiereProjectParseResult, PrprojGenerateResult, PsdParseResult,
    SubfoldersPreflightResult,
};
use afm_core::afm_prod::{
    self, AfmFolderAnalytics, BackupSyncResult, DiskHealthResult, PvSeparateResult,
};
use afm_core::db::{AfmDb, FuzzyIndexEntry};
use afm_core::fs_engine::{
    self, ArchiveExtractResult, ArchiveListResult, BatchRenameInput, BatchRenameResult,
    CrudPathResult, DeleteResult, FolderStatsResult, FsItem, PasteResult, ReadImageBase64Result,
    ReadTextFileResult, SiblingMediaResult, UndoFileOpResult, UndoRenameResult,
};
use afm_core::thumbnails::{self, VideoMetadataResult};
use afm_core::win_shell::{
    self, DefaultStatus, DriveInfo, OsClipboardFiles, QuickAccessItem, QuickLookResult,
    RegisterDefaultResult,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter};
use tauri_plugin_dialog::DialogExt;
use tokio_util::sync::CancellationToken;

pub struct AppState {
    pub db: AfmDb,
    pub active_scan_token: Mutex<Option<CancellationToken>>,
    pub active_watch_token: Mutex<Option<CancellationToken>>,
    pub active_thumb_token: Mutex<Option<CancellationToken>>,
    pub initial_file: Mutex<Option<String>>,
    pub initial_dual_sync: Mutex<Option<serde_json::Value>>,
}

impl AppState {
    pub fn new(db: AfmDb, initial_file: Option<String>) -> Self {
        Self {
            db,
            active_scan_token: Mutex::new(None),
            active_watch_token: Mutex::new(None),
            active_thumb_token: Mutex::new(None),
            initial_file: Mutex::new(initial_file),
            initial_dual_sync: Mutex::new(None),
        }
    }

    pub fn reset_scan_token(&self) -> CancellationToken {
        let mut guard = self.active_scan_token.lock().unwrap();
        if let Some(prev) = guard.take() {
            prev.cancel();
        }
        let next = CancellationToken::new();
        *guard = Some(next.clone());
        next
    }

    pub fn reset_watch_token(&self) -> CancellationToken {
        let mut guard = self.active_watch_token.lock().unwrap();
        if let Some(prev) = guard.take() {
            prev.cancel();
        }
        let next = CancellationToken::new();
        *guard = Some(next.clone());
        next
    }

    pub fn reset_thumb_token(&self) -> CancellationToken {
        let mut guard = self.active_thumb_token.lock().unwrap();
        if let Some(prev) = guard.take() {
            prev.cancel();
        }
        let next = CancellationToken::new();
        *guard = Some(next.clone());
        next
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressPayload {
    pub message: String,
    pub percent: u8,
}

#[tauri::command]
pub async fn list_dir_stream(
    dir_path: String,
    on_chunk: Channel<Vec<FsItem>>,
    state: tauri::State<'_, AppState>,
) -> Result<usize, String> {
    let cancel = state.reset_scan_token();
    let (tx, mut rx) = tokio::sync::mpsc::channel::<Vec<FsItem>>(16);
    let db_for_index = state.db.clone();
    let dir_for_index = dir_path.clone();

    let forward = tokio::spawn(async move {
        let mut indexed = false;
        while let Some(chunk) = rx.recv().await {
            if !indexed {
                indexed = true;
                let db_clone = db_for_index.clone();
                let batch: Vec<(String, String, bool)> = chunk
                    .iter()
                    .filter(|i| i.is_dir)
                    .map(|i| (i.full_path.clone(), i.name.clone(), true))
                    .collect();
                let dir_name = std::path::Path::new(&dir_for_index)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| dir_for_index.clone());
                let dir_p = dir_for_index.clone();
                tokio::task::spawn_blocking(move || {
                    let _ = db_clone.record_fuzzy_visit(&dir_p, &dir_name, true);
                    let _ = db_clone.index_fuzzy_batch(&batch);
                });
            }
            if on_chunk.send(chunk).is_err() {
                break;
            }
        }
    });

    let total = fs_engine::list_dir_stream(dir_path, tx, cancel).await?;
    let _ = forward.await;
    Ok(total)
}

#[tauri::command]
pub async fn watch_dir(
    dir_path: String,
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let cancel = state.reset_watch_token();
    fs_engine::spawn_dir_watcher(dir_path, cancel, move |changed_dir| {
        let _ = app.emit("fs:changed", changed_dir);
    });
    Ok(())
}

#[tauri::command]
pub async fn search_fuzzy_index(
    query: String,
    limit: Option<usize>,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<FuzzyIndexEntry>, String> {
    let db = state.db.clone();
    let lim = limit.unwrap_or(30);
    tokio::task::spawn_blocking(move || db.search_fuzzy_index(&query, lim).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn request_thumbnails_batch(
    paths: Vec<String>,
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let cancel = state.reset_thumb_token();
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        thumbnails::process_thumbnails_stream(&db, &paths, &cancel, |payload| {
            let _ = app.emit("thumb:ready", payload);
        });
    });
    Ok(())
}

#[tauri::command]
pub async fn get_drives() -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(win_shell::get_drives)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_drives_with_space() -> Result<Vec<DriveInfo>, String> {
    tokio::task::spawn_blocking(win_shell::get_drives_with_space)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_quick_access() -> Result<Vec<QuickAccessItem>, String> {
    tokio::task::spawn_blocking(win_shell::get_quick_access)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_image_base64(file_path: String) -> Result<ReadImageBase64Result, String> {
    tokio::task::spawn_blocking(move || fs_engine::read_image_base64(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_text_file(
    file_path: String,
    max_bytes: Option<usize>,
) -> Result<ReadTextFileResult, String> {
    tokio::task::spawn_blocking(move || fs_engine::read_text_file(&file_path, max_bytes))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_doc_preview(file_path: String) -> Result<ReadTextFileResult, String> {
    tokio::task::spawn_blocking(move || fs_engine::read_doc_preview(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn select_folder(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let path = folder.and_then(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned());
        let _ = tx.send(path);
    });
    rx.await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dialog_open_folder(app: AppHandle) -> Result<Option<String>, String> {
    select_folder(app).await
}

#[tauri::command]
pub async fn dialog_open_file(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_file(move |file| {
        let path = file.and_then(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned());
        let _ = tx.send(path);
    });
    rx.await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_snapshot(
    app: AppHandle,
    data_url: String,
    default_name: String,
) -> Result<serde_json::Value, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_file_name(&default_name)
        .save_file(move |file| {
            let path = file.and_then(|f| f.into_path().ok());
            let _ = tx.send(path);
        });

    let Some(target) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(serde_json::json!({ "ok": false, "error": "Cancelled" }));
    };

    let b64 = data_url
        .split_once(",")
        .map(|(_, r)| r)
        .unwrap_or(&data_url);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| e.to_string())?;
    std::fs::write(&target, bytes).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "ok": true, "filePath": target.to_string_lossy() }))
}

#[tauri::command]
pub async fn open_in_explorer(file_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || win_shell::open_in_explorer(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_external(file_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || win_shell::open_external(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_initial_file(state: tauri::State<'_, AppState>) -> Result<Option<String>, String> {
    let guard = state.initial_file.lock().unwrap();
    Ok(guard.clone())
}

#[tauri::command]
pub async fn get_video_metadata(
    file_path: String,
    state: tauri::State<'_, AppState>,
) -> Result<VideoMetadataResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || thumbnails::get_video_metadata(&db, &file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_video_duration(file_path: String) -> Result<f64, String> {
    tokio::task::spawn_blocking(move || thumbnails::get_video_duration(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn register_default_viewer(
    categories: Vec<String>,
) -> Result<RegisterDefaultResult, String> {
    tokio::task::spawn_blocking(move || win_shell::register_default_viewer(&categories))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_default_status() -> Result<DefaultStatus, String> {
    tokio::task::spawn_blocking(win_shell::check_default_status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn unregister_default_viewer() -> Result<RegisterDefaultResult, String> {
    tokio::task::spawn_blocking(win_shell::unregister_default_viewer)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_windows_default_apps_settings() -> Result<bool, String> {
    tokio::task::spawn_blocking(win_shell::open_windows_default_apps_settings)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn parse_psd(file_path: String) -> Result<PsdParseResult, String> {
    tokio::task::spawn_blocking(move || adobe::parse_psd(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn parse_prproj(file_path: String) -> Result<PremiereProjectParseResult, String> {
    tokio::task::spawn_blocking(move || adobe::parse_prproj(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn analyze_afm_folder(
    folder_path: String,
    state: tauri::State<'_, AppState>,
) -> Result<AfmFolderAnalytics, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || afm_prod::analyze_afm_folder(&db, &folder_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_afm_stage(
    folder_path: String,
    stage: String,
    state: tauri::State<'_, AppState>,
) -> Result<bool, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.set_folder_stage(&folder_path, &stage).is_ok())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn generate_premiere_project(
    payload: serde_json::Value,
) -> Result<PrprojGenerateResult, String> {
    let folder_path = payload
        .get("folderPath")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let project_name = payload
        .get("projectName")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let res_str = payload
        .get("resolution")
        .and_then(|v| v.as_str())
        .unwrap_or("1080p");
    let (width, height) = if res_str == "4k" {
        (3840, 2160)
    } else {
        (1920, 1080)
    };
    let fps = payload.get("fps").and_then(|v| v.as_u64()).unwrap_or(25) as u32;

    tokio::task::spawn_blocking(move || {
        adobe::generate_premiere_project(
            &folder_path,
            project_name.as_deref(),
            width,
            height,
            fps,
            |_, _| {},
        )
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_subfolders_preflight(
    folder_path: String,
) -> Result<SubfoldersPreflightResult, String> {
    tokio::task::spawn_blocking(move || adobe::get_subfolders_preflight(&folder_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn prproj_get_template_status() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "ok": true, "ready": true }))
}

#[tauri::command]
pub async fn prproj_scan_subfolders(
    params: serde_json::Value,
) -> Result<SubfoldersPreflightResult, String> {
    let folder_path = params
        .get("folderPath")
        .or_else(|| params.get("parentFolder"))
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    get_subfolders_preflight(folder_path).await
}

#[tauri::command]
pub async fn prproj_scan(params: serde_json::Value) -> Result<SubfoldersPreflightResult, String> {
    prproj_scan_subfolders(params).await
}

#[tauri::command]
pub async fn prproj_generate(
    params: serde_json::Value,
    on_progress: Channel<ProgressPayload>,
) -> Result<PrprojGenerateResult, String> {
    let folder_path = params
        .get("folderPath")
        .or_else(|| params.get("parentFolder"))
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let project_name = params
        .get("projectName")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let fps = params.get("fps").and_then(|v| v.as_u64()).unwrap_or(25) as u32;

    tokio::task::spawn_blocking(move || {
        adobe::generate_premiere_project(
            &folder_path,
            project_name.as_deref(),
            1920,
            1080,
            fps,
            |msg, pct| {
                let _ = on_progress.send(ProgressPayload {
                    message: msg.to_string(),
                    percent: pct,
                });
            },
        )
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn prproj_generate_relink_manifest(
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let folder_path = params
        .get("folderPath")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    Ok(serde_json::json!({ "ok": true, "folderPath": folder_path }))
}

#[tauri::command]
pub async fn open_one_tap(target_path: Option<String>) -> Result<serde_json::Value, String> {
    if let Some(p) = target_path {
        let _ = win_shell::open_external(&p);
        return Ok(serde_json::json!({ "ok": true, "path": p }));
    }
    Ok(serde_json::json!({ "ok": false, "error": "One Tap executable not configured" }))
}

#[tauri::command]
pub async fn send_to_title_adder(folder_path: String) -> Result<serde_json::Value, String> {
    let _ = folder_path;
    Ok(serde_json::json!({ "ok": false, "error": "Title Adder companion not running" }))
}

#[tauri::command]
pub async fn open_separate_player(file_path: String) -> Result<serde_json::Value, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    std::process::Command::new(exe)
        .arg(&file_path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn get_task_tracker_stats(
    _date_session: String,
    _safar_name: Option<String>,
) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "ok": false, "error": "One Tap Tracker DB not found" }))
}

#[tauri::command]
pub async fn verify_backup_sync(
    folder_path: String,
    target_backup_dir: String,
    state: tauri::State<'_, AppState>,
) -> Result<BackupSyncResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        afm_prod::verify_backup_sync(&db, &folder_path, &target_backup_dir)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn separate_photos_and_videos(
    source_dir: String,
    dest_dir: Option<String>,
    mode: Option<String>,
) -> Result<PvSeparateResult, String> {
    let m = mode.unwrap_or_else(|| "copy".into());
    tokio::task::spawn_blocking(move || {
        afm_prod::separate_photos_and_videos(&source_dir, dest_dir.as_deref(), &m)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dispatch_ambient_event(
    _payload: serde_json::Value,
) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub async fn get_disk_health(drive_path: String) -> Result<DiskHealthResult, String> {
    tokio::task::spawn_blocking(move || afm_prod::get_disk_health(&drive_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_folder(
    parent_dir: String,
    custom_name: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<CrudPathResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let res = fs_engine::create_folder(&parent_dir, custom_name.as_deref());
        if res.ok {
            if let Some(ref p) = res.path {
                let _ = db.record_file_op("create_folder", p, p);
            }
        }
        res
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_file(
    parent_dir: String,
    file_name: Option<String>,
    default_content: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<CrudPathResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let res = fs_engine::create_file(&parent_dir, file_name.as_deref(), default_content.as_deref());
        if res.ok {
            if let Some(ref p) = res.path {
                let _ = db.record_file_op("create_file", p, p);
            }
        }
        res
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn rename_item(
    old_path: String,
    new_name: String,
    state: tauri::State<'_, AppState>,
) -> Result<CrudPathResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let res = fs_engine::rename_item(&old_path, &new_name);
        if res.ok {
            if let Some(ref np) = res.new_path {
                let _ = db.record_file_op("rename", &old_path, np);
            }
        }
        res
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn batch_rename(
    items: Vec<BatchRenameInput>,
    state: tauri::State<'_, AppState>,
) -> Result<BatchRenameResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || fs_engine::batch_rename(&db, &items))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn undo_batch_rename(
    history_id: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<UndoRenameResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || fs_engine::undo_batch_rename(&db, history_id.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_sibling_media_files(file_path: String) -> Result<SiblingMediaResult, String> {
    tokio::task::spawn_blocking(move || fs_engine::get_sibling_media_files(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn quick_look(file_path: String) -> Result<QuickLookResult, String> {
    tokio::task::spawn_blocking(move || win_shell::invoke_quick_look(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn is_quick_look_available() -> Result<bool, String> {
    tokio::task::spawn_blocking(win_shell::is_quick_look_available)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_items(
    file_paths: Vec<String>,
    permanent: Option<bool>,
) -> Result<DeleteResult, String> {
    let perm = permanent.unwrap_or(false);
    tokio::task::spawn_blocking(move || fs_engine::delete_items(&file_paths, perm))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clipboard_paste(
    target_dir: String,
    source_paths: Vec<String>,
    operation: String,
) -> Result<PasteResult, String> {
    tokio::task::spawn_blocking(move || {
        fs_engine::clipboard_paste(&target_dir, &source_paths, &operation)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn duplicate_item(source_path: String) -> Result<CrudPathResult, String> {
    tokio::task::spawn_blocking(move || fs_engine::duplicate_item(&source_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_items_by_paths(file_paths: Vec<String>) -> Result<Vec<FsItem>, String> {
    tokio::task::spawn_blocking(move || fs_engine::get_items_by_paths(&file_paths))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_file_tags(
    state: tauri::State<'_, AppState>,
) -> Result<HashMap<String, String>, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.get_all_file_tags().map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_file_tag(
    file_path: String,
    tag_color: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let db = state.db.clone();
    let res = tokio::task::spawn_blocking(move || {
        db.set_file_tag(&file_path, tag_color.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?;
    match res {
        Ok(()) => Ok(serde_json::json!({ "ok": true })),
        Err(e) => Ok(serde_json::json!({ "ok": false, "error": e })),
    }
}

#[tauri::command]
pub async fn load_user_profile() -> Result<serde_json::Value, String> {
    let profile_path: Option<PathBuf> = dirs::data_dir().map(|d| d.join("One Tap").join("user-profile.json"));
    if let Some(p) = profile_path {
        if p.exists() {
            if let Ok(txt) = std::fs::read_to_string(p) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&txt) {
                    return Ok(val);
                }
            }
        }
    }
    Ok(serde_json::json!(null))
}

#[tauri::command]
pub async fn get_initial_dual_sync(
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let guard = state.initial_dual_sync.lock().unwrap();
    Ok(guard.clone().unwrap_or(serde_json::Value::Null))
}

#[tauri::command]
pub async fn clear_initial_dual_sync(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let mut guard = state.initial_dual_sync.lock().unwrap();
    *guard = None;
    Ok(true)
}

#[tauri::command]
pub async fn deep_search_dir(
    dir_path: String,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<FsItem>, String> {
    let lim = max_results.unwrap_or(200);
    tokio::task::spawn_blocking(move || fs_engine::deep_search_dir(&dir_path, &query, lim))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_archive_contents(archive_path: String) -> Result<ArchiveListResult, String> {
    tokio::task::spawn_blocking(move || fs_engine::list_archive_contents(&archive_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn extract_archive(
    archive_path: String,
    dest_dir: Option<String>,
) -> Result<ArchiveExtractResult, String> {
    tokio::task::spawn_blocking(move || {
        fs_engine::extract_archive(&archive_path, dest_dir.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_in_terminal(dir_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || fs_engine::open_in_terminal(&dir_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_os_clipboard_files(paths: Vec<String>, is_cut: bool) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || win_shell::set_os_clipboard_files(&paths, is_cut))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_os_clipboard_files() -> Result<OsClipboardFiles, String> {
    tokio::task::spawn_blocking(win_shell::get_os_clipboard_files)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_paste_conflicts(
    target_dir: String,
    source_paths: Vec<String>,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || fs_engine::check_paste_conflicts(&target_dir, &source_paths))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clipboard_paste_with_options(
    target_dir: String,
    source_paths: Vec<String>,
    operation: String,
    conflict_mode: Option<String>,
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<PasteResult, String> {
    let db = state.db.clone();
    let mode = conflict_mode.unwrap_or_else(|| "rename".into());
    tokio::task::spawn_blocking(move || {
        fs_engine::clipboard_paste_with_options(
            &db,
            &target_dir,
            &source_paths,
            &operation,
            &mode,
            |prog| {
                let _ = app.emit("fs:pasteProgress", prog);
            },
        )
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn undo_last_file_op(
    state: tauri::State<'_, AppState>,
) -> Result<UndoFileOpResult, String> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || fs_engine::undo_last_file_op(&db))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_with_dialog(file_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || win_shell::open_with_dialog(&file_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn open_recycle_bin() -> Result<bool, String> {
    tokio::task::spawn_blocking(win_shell::open_recycle_bin)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn empty_recycle_bin() -> Result<bool, String> {
    tokio::task::spawn_blocking(win_shell::empty_recycle_bin)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_folder_stats_recursive(folder_path: String) -> Result<FolderStatsResult, String> {
    tokio::task::spawn_blocking(move || fs_engine::get_folder_stats_recursive(&folder_path))
        .await
        .map_err(|e| e.to_string())
}
