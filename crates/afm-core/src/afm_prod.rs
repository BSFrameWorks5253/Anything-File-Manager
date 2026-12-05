use crate::db::{AfmDb, BackupSyncRunRow, FolderAnalyticsRow};
use crate::win_shell;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AfmFolderAnalytics {
    pub folder_type: String,
    pub folder_name: String,
    pub folder_path: String,
    pub stage: String,
    pub subfolder_count: usize,
    pub video_clip_count: usize,
    pub still_photo_count: usize,
    pub prproj_count: usize,
    pub psd_count: usize,
    pub total_storage_bytes: u64,
    pub cumulative_duration_seconds: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSyncResult {
    pub ok: bool,
    pub total_files: usize,
    pub matched_files: usize,
    pub missing_files: Vec<String>,
    pub mismatched_files: Vec<String>,
    pub total_bytes: u64,
    pub backup_bytes: u64,
    pub is_fully_synced: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PvSeparateResult {
    pub ok: bool,
    pub photo_count: usize,
    pub video_count: usize,
    pub moved_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dest_dir: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskHealthResult {
    pub ok: bool,
    pub drive: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub free_percent: f64,
    pub is_low_space: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn is_video_ext(ext: &str) -> bool {
    matches!(
        ext.to_lowercase().as_str(),
        "mp4" | "mov" | "avi" | "mkv" | "mts" | "m2ts" | "mxf" | "wmv" | "flv" | "webm" | "m4v"
            | "mpg" | "mpeg" | "3gp" | "braw" | "r3d" | "ts" | "insv"
    )
}

fn is_photo_ext(ext: &str) -> bool {
    matches!(
        ext.to_lowercase().as_str(),
        "jpg" | "jpeg" | "png" | "cr2" | "cr3" | "nef" | "arw" | "dng" | "raf" | "raw" | "orf"
            | "rw2" | "webp" | "tiff" | "tif"
    )
}

pub fn classify_folder_type(folder_name: &str) -> &'static str {
    let trimmed = folder_name.trim();
    // Simple structural taxonomy matching afm.ipc.ts
    if trimmed.len() >= 10
        && trimmed.chars().take(4).all(|c| c.is_ascii_digit())
        && (trimmed.ends_with('M') || trimmed.ends_with('E') || trimmed.ends_with('m') || trimmed.ends_with('e'))
    {
        return "date_session";
    }
    if trimmed.len() >= 7 && trimmed.chars().take(4).all(|c| c.is_ascii_digit()) {
        return "master_safar";
    }
    if trimmed.contains('-') && trimmed.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
        return "slot_item_a";
    }
    "generic"
}

pub fn analyze_afm_folder(db: &AfmDb, folder_path: &str) -> AfmFolderAnalytics {
    let root = Path::new(folder_path);
    let folder_name = root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| folder_path.to_string());
    let folder_type = classify_folder_type(&folder_name).to_string();

    let stage = db
        .get_folder_stage(folder_path)
        .ok()
        .flatten()
        .unwrap_or_else(|| "ingest".to_string());

    let mut subfolder_count = 0usize;
    let mut video_clip_count = 0usize;
    let mut still_photo_count = 0usize;
    let mut prproj_count = 0usize;
    let mut psd_count = 0usize;
    let mut total_storage_bytes = 0u64;
    let mut total_files = 0i64;

    for entry in WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        let p = entry.path();
        if p == root {
            continue;
        }
        if p.is_dir() {
            if p.parent() == Some(root) {
                subfolder_count += 1;
            }
            continue;
        }
        total_files += 1;
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        total_storage_bytes += size;

        if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
            let lower = ext.to_lowercase();
            if is_video_ext(&lower) {
                video_clip_count += 1;
            } else if is_photo_ext(&lower) {
                still_photo_count += 1;
            } else if lower == "prproj" {
                prproj_count += 1;
            } else if lower == "psd" || lower == "psb" {
                psd_count += 1;
            }
        }
    }

    let _ = db.upsert_folder_analytics(&FolderAnalyticsRow {
        folder_path: folder_path.to_string(),
        production_stage: stage.clone(),
        total_files,
        total_bytes: total_storage_bytes as i64,
        photo_count: still_photo_count as i64,
        video_count: video_clip_count as i64,
        prproj_count: prproj_count as i64,
        psd_count: psd_count as i64,
        last_scanned_at: now_millis(),
    });

    AfmFolderAnalytics {
        folder_type,
        folder_name,
        folder_path: folder_path.to_string(),
        stage,
        subfolder_count,
        video_clip_count,
        still_photo_count,
        prproj_count,
        psd_count,
        total_storage_bytes,
        cumulative_duration_seconds: 0.0,
    }
}

pub fn verify_backup_sync(db: &AfmDb, source_dir: &str, backup_dir: &str) -> BackupSyncResult {
    let src_root = Path::new(source_dir);
    let bkp_root = Path::new(backup_dir);
    if !src_root.exists() || !bkp_root.exists() {
        return BackupSyncResult {
            ok: false,
            total_files: 0,
            matched_files: 0,
            missing_files: vec![],
            mismatched_files: vec![],
            total_bytes: 0,
            backup_bytes: 0,
            is_fully_synced: false,
            error: Some("Source or backup directory does not exist".into()),
        };
    }

    let src_files: Vec<(String, u64)> = WalkDir::new(src_root)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_file())
        .filter_map(|e| {
            let rel = e.path().strip_prefix(src_root).ok()?;
            let size = e.metadata().ok()?.len();
            Some((rel.to_string_lossy().replace('\\', "/"), size))
        })
        .collect();

    let bkp_map: HashMap<String, u64> = WalkDir::new(bkp_root)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_file())
        .filter_map(|e| {
            let rel = e.path().strip_prefix(bkp_root).ok()?;
            let size = e.metadata().ok()?.len();
            Some((rel.to_string_lossy().replace('\\', "/"), size))
        })
        .collect();

    let total_bytes: u64 = src_files.iter().map(|(_, s)| *s).sum();
    let backup_bytes: u64 = bkp_map.values().sum();

    let mut matched_files = 0usize;
    let mut missing_files = Vec::new();
    let mut mismatched_files = Vec::new();

    for (rel, size) in &src_files {
        match bkp_map.get(rel) {
            None => missing_files.push(rel.clone()),
            Some(b_size) if b_size != size => mismatched_files.push(rel.clone()),
            Some(_) => matched_files += 1,
        }
    }

    let is_fully_synced = missing_files.is_empty() && mismatched_files.is_empty();
    let status = if is_fully_synced { "synced" } else { "drifted" };

    let _ = db.record_backup_sync_run(&BackupSyncRunRow {
        run_id: Uuid::new_v4().to_string(),
        source_dir: source_dir.to_string(),
        backup_dir: backup_dir.to_string(),
        matched_count: matched_files as i64,
        missing_count: missing_files.len() as i64,
        mismatch_count: mismatched_files.len() as i64,
        status: status.to_string(),
        checked_at: now_millis(),
    });

    BackupSyncResult {
        ok: true,
        total_files: src_files.len(),
        matched_files,
        missing_files,
        mismatched_files,
        total_bytes,
        backup_bytes,
        is_fully_synced,
        error: None,
    }
}

pub fn separate_photos_and_videos(
    source_dir: &str,
    dest_dir: Option<&str>,
    mode: &str,
) -> PvSeparateResult {
    let src = Path::new(source_dir);
    let dst_root = dest_dir
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| src.to_path_buf());
    let photos_dir = dst_root.join("Photos");
    let videos_dir = dst_root.join("Videos");

    let is_move = mode.eq_ignore_ascii_case("move");

    let files: Vec<PathBuf> = WalkDir::new(src)
        .max_depth(1)
        .into_iter()
        .filter_map(|e| e.ok())
        .map(|e| e.path().to_path_buf())
        .filter(|p| p.is_file())
        .collect();

    let results: Vec<(bool, bool, bool)> = files
        .par_iter()
        .map(|file| {
            let ext = file
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or_default();
            let is_p = is_photo_ext(ext);
            let is_v = is_video_ext(ext);
            if !is_p && !is_v {
                return (false, false, false);
            }
            let target_dir = if is_p { &photos_dir } else { &videos_dir };
            let _ = fs::create_dir_all(target_dir);
            let Some(name) = file.file_name() else {
                return (false, false, false);
            };
            let dest_path = target_dir.join(name);
            let ok = if is_move {
                fs::rename(file, &dest_path).is_ok()
                    || (fs::copy(file, &dest_path).is_ok() && fs::remove_file(file).is_ok())
            } else {
                fs::copy(file, &dest_path).is_ok()
            };
            (is_p, is_v, ok)
        })
        .collect();

    let mut photo_count = 0usize;
    let mut video_count = 0usize;
    let mut moved_count = 0usize;
    for (p, v, ok) in results {
        if ok {
            moved_count += 1;
            if p {
                photo_count += 1;
            }
            if v {
                video_count += 1;
            }
        }
    }

    PvSeparateResult {
        ok: true,
        photo_count,
        video_count,
        moved_count,
        dest_dir: Some(dst_root.to_string_lossy().into_owned()),
        error: None,
    }
}

pub fn get_disk_health(drive_path: &str) -> DiskHealthResult {
    let drives = win_shell::get_drives_with_space();
    let norm = drive_path.trim().to_uppercase();
    let matched = drives.into_iter().find(|d| {
        let dl = d.drive.to_uppercase();
        norm.starts_with(dl.trim_end_matches('\\'))
    });

    match matched {
        Some(d) => {
            let free_percent = if d.total > 0 {
                ((d.free as f64 / d.total as f64) * 1000.0).round() / 10.0
            } else {
                0.0
            };
            let is_low_space = free_percent < 10.0;
            DiskHealthResult {
                ok: true,
                drive: d.drive,
                total_bytes: d.total,
                free_bytes: d.free,
                free_percent,
                is_low_space,
                warning: if is_low_space {
                    Some(format!("Low disk space ({:.1}% free)", free_percent))
                } else {
                    None
                },
            }
        }
        None => DiskHealthResult {
            ok: false,
            drive: drive_path.to_string(),
            total_bytes: 0,
            free_bytes: 0,
            free_percent: 0.0,
            is_low_space: false,
            warning: Some("Drive not found".into()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_backup_sync_verify() {
        let tmp = std::env::temp_dir().join(format!("afm_sync_test_{}", Uuid::new_v4()));
        let src = tmp.join("src");
        let bkp = tmp.join("bkp");
        fs::create_dir_all(&src).unwrap();
        fs::create_dir_all(&bkp).unwrap();
        fs::write(src.join("a.mp4"), b"12345").unwrap();
        fs::write(bkp.join("a.mp4"), b"12345").unwrap();

        let db = AfmDb::open_in_memory().unwrap();
        let res = verify_backup_sync(&db, &src.to_string_lossy(), &bkp.to_string_lossy());
        assert!(res.ok);
        assert!(res.is_fully_synced);
        assert_eq!(res.matched_files, 1);

        let _ = fs::remove_dir_all(&tmp);
    }
}
