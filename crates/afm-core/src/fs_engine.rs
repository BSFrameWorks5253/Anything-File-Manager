use crate::db::{AfmDb, RenamePair};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FsItem {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime: i64,
    pub ext: String,
    pub full_path: String,
    pub is_hidden: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub child_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRenameInput {
    pub old_path: String,
    pub new_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRenameResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub renamed_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub history_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoRenameResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reverted_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrudPathResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub ok: bool,
    pub deleted_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub errors: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteResult {
    pub ok: bool,
    pub pasted_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub errors: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiblingMediaResult {
    pub ok: bool,
    pub items: Vec<FsItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadImageBase64Result {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadTextFileResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_truncated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[cfg(windows)]
fn is_windows_hidden(meta: &fs::Metadata, name: &str) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
    (meta.file_attributes() & FILE_ATTRIBUTE_HIDDEN) != 0 || name.starts_with('.')
}

#[cfg(not(windows))]
fn is_windows_hidden(_meta: &fs::Metadata, name: &str) -> bool {
    name.starts_with('.')
}

pub fn fs_item_from_path(path: &Path) -> Option<FsItem> {
    let meta = fs::metadata(path).ok()?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    let is_dir = meta.is_dir();
    let ext = if is_dir {
        String::new()
    } else {
        path.extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default()
    };
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);

    Some(FsItem {
        is_hidden: is_windows_hidden(&meta, &name),
        name,
        is_dir,
        size: if is_dir { 0 } else { meta.len() },
        mtime,
        ext,
        full_path: path.to_string_lossy().into_owned(),
        child_count: None,
    })
}

/// Streams directory entries in chunks of 500 using jwalk so the UI renders the first screenful in <50ms.
pub async fn list_dir_stream(
    dir_path: String,
    tx: mpsc::Sender<Vec<FsItem>>,
    cancel: CancellationToken,
) -> Result<usize, String> {
    tokio::task::spawn_blocking(move || {
        let mut batch = Vec::with_capacity(500);
        let mut total = 0usize;

        let walker = jwalk::WalkDir::new(&dir_path)
            .min_depth(1)
            .max_depth(1)
            .skip_hidden(false)
            .sort(true);

        for entry in walker {
            if cancel.is_cancelled() {
                break;
            }
            let Ok(entry) = entry else { continue };
            let Ok(meta) = entry.metadata() else { continue };
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_dir = meta.is_dir();
            let ext = if is_dir {
                String::new()
            } else {
                path.extension()
                    .map(|e| e.to_string_lossy().to_lowercase())
                    .unwrap_or_default()
            };
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);

            batch.push(FsItem {
                is_hidden: is_windows_hidden(&meta, &name),
                name,
                is_dir,
                size: if is_dir { 0 } else { meta.len() },
                mtime,
                ext,
                full_path: path.to_string_lossy().into_owned(),
                child_count: None,
            });

            total += 1;
            if batch.len() >= 500 && tx.blocking_send(std::mem::take(&mut batch)).is_err() {
                break;
            }
        }

        if !batch.is_empty() && !cancel.is_cancelled() {
            let _ = tx.blocking_send(batch);
        }
        Ok(total)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn get_items_by_paths(file_paths: &[String]) -> Vec<FsItem> {
    file_paths
        .iter()
        .filter_map(|p| fs_item_from_path(Path::new(p)))
        .collect()
}

pub fn get_sibling_media_files(file_path: &str) -> SiblingMediaResult {
    let target = Path::new(file_path);
    let Some(dir) = target.parent() else {
        return SiblingMediaResult {
            ok: false,
            items: vec![],
            error: Some("No parent directory".into()),
        };
    };

    let media_exts: HashSet<&str> = [
        "jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "avif", "tiff", "tif", "cr2", "cr3",
        "nef", "arw", "dng", "raf", "raw", "orf", "rw2", "mp4", "mov", "mkv", "avi", "webm",
        "m4v", "wmv", "flv", "m2ts", "mts", "mpg", "mpeg", "3gp", "ts", "braw", "r3d", "psd",
    ]
    .into_iter()
    .collect();

    let Ok(entries) = fs::read_dir(dir) else {
        return SiblingMediaResult {
            ok: false,
            items: vec![],
            error: Some("Failed to read parent directory".into()),
        };
    };

    let mut items: Vec<FsItem> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| fs_item_from_path(&e.path()))
        .filter(|item| !item.is_dir && media_exts.contains(item.ext.as_str()))
        .collect();

    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    SiblingMediaResult {
        ok: true,
        items,
        error: None,
    }
}

pub fn read_image_base64(file_path: &str) -> ReadImageBase64Result {
    let path = Path::new(file_path);
    match fs::read(path) {
        Ok(bytes) => {
            let mime = mime_guess::from_path(path)
                .first_or_octet_stream()
                .to_string();
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            ReadImageBase64Result {
                ok: true,
                data_url: Some(format!("data:{};base64,{}", mime, b64)),
                error: None,
            }
        }
        Err(e) => ReadImageBase64Result {
            ok: false,
            data_url: None,
            error: Some(e.to_string()),
        },
    }
}

pub fn read_text_file(file_path: &str, max_bytes: Option<usize>) -> ReadTextFileResult {
    let limit = max_bytes.unwrap_or(512 * 1024);
    let path = Path::new(file_path);
    let meta = match fs::metadata(path) {
        Ok(m) => m,
        Err(e) => {
            return ReadTextFileResult {
                ok: false,
                content: None,
                line_count: None,
                is_truncated: None,
                total_bytes: None,
                error: Some(e.to_string()),
            };
        }
    };
    let total_bytes = meta.len();
    match fs::read(path) {
        Ok(bytes) => {
            let is_truncated = bytes.len() > limit;
            let slice = if is_truncated { &bytes[..limit] } else { &bytes[..] };
            let content = String::from_utf8_lossy(slice).into_owned();
            let line_count = content.lines().count();
            ReadTextFileResult {
                ok: true,
                content: Some(content),
                line_count: Some(line_count),
                is_truncated: Some(is_truncated),
                total_bytes: Some(total_bytes),
                error: None,
            }
        }
        Err(e) => ReadTextFileResult {
            ok: false,
            content: None,
            line_count: None,
            is_truncated: None,
            total_bytes: Some(total_bytes),
            error: Some(e.to_string()),
        },
    }
}

fn extract_docx_text(bytes: &[u8]) -> Option<String> {
    use flate2::read::DeflateDecoder;
    use quick_xml::events::Event;
    use quick_xml::Reader;
    use std::io::Read;

    // Scan ZIP local file headers (PK\x03\x04) for word/document.xml
    let mut pos = 0usize;
    let mut doc_xml: Option<String> = None;
    while pos + 30 <= bytes.len() {
        if &bytes[pos..pos + 4] != b"PK\x03\x04" {
            pos += 1;
            continue;
        }
        let method = u16::from_le_bytes([bytes[pos + 8], bytes[pos + 9]]);
        let comp_size = u32::from_le_bytes([bytes[pos + 18], bytes[pos + 19], bytes[pos + 20], bytes[pos + 21]]) as usize;
        let name_len = u16::from_le_bytes([bytes[pos + 26], bytes[pos + 27]]) as usize;
        let extra_len = u16::from_le_bytes([bytes[pos + 28], bytes[pos + 29]]) as usize;
        let name_start = pos + 30;
        let data_start = name_start + name_len + extra_len;
        if data_start > bytes.len() {
            break;
        }
        let name = String::from_utf8_lossy(&bytes[name_start..name_start + name_len]);
        if name == "word/document.xml" {
            let data_end = if comp_size > 0 && data_start + comp_size <= bytes.len() {
                data_start + comp_size
            } else {
                bytes.len()
            };
            let slice = &bytes[data_start..data_end];
            if method == 0 {
                doc_xml = Some(String::from_utf8_lossy(slice).into_owned());
            } else if method == 8 {
                let mut dec = DeflateDecoder::new(slice);
                let mut out = String::new();
                if dec.read_to_string(&mut out).is_ok() || !out.is_empty() {
                    doc_xml = Some(out);
                }
            }
            break;
        }
        pos = if comp_size > 0 {
            data_start + comp_size
        } else {
            data_start
        };
    }

    let xml = doc_xml?;
    let mut reader = Reader::from_str(&xml);
    let mut out = String::new();
    let mut buf = Vec::new();
    let mut in_text = false;
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                let name = e.name();
                if name.as_ref() == b"w:t" {
                    in_text = true;
                }
            }
            Ok(Event::End(ref e)) => {
                let name = e.name();
                if name.as_ref() == b"w:t" {
                    in_text = false;
                } else if name.as_ref() == b"w:p" && !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            Ok(Event::Text(e)) if in_text => {
                out.push_str(&String::from_utf8_lossy(e.as_ref()));
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
        if out.len() > 16384 {
            break;
        }
    }
    let trimmed = out.trim().to_string();
    if trimmed.is_empty() { None } else { Some(trimmed) }
}

fn extract_legacy_doc_text(bytes: &[u8]) -> Option<String> {
    let mut runs = Vec::new();
    let mut current = String::new();
    for &b in bytes.iter().take(256 * 1024) {
        if (0x20..=0x7E).contains(&b) || b == b'\n' || b == b'\r' || b == b'\t' {
            current.push(b as char);
        } else {
            if current.trim().len() >= 12 {
                runs.push(current.trim().to_string());
            }
            current.clear();
        }
        if runs.len() >= 40 {
            break;
        }
    }
    if current.trim().len() >= 12 {
        runs.push(current.trim().to_string());
    }
    if runs.is_empty() {
        None
    } else {
        Some(runs.join("\n"))
    }
}

pub fn read_doc_preview(file_path: &str) -> ReadTextFileResult {
    let path = Path::new(file_path);
    let Ok(bytes) = fs::read(path) else {
        return ReadTextFileResult {
            ok: false,
            content: None,
            line_count: None,
            is_truncated: None,
            total_bytes: None,
            error: Some("Failed to read document".into()),
        };
    };
    let total_bytes = bytes.len() as u64;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();

    let extracted = if ext == "docx" {
        extract_docx_text(&bytes)
    } else {
        extract_legacy_doc_text(&bytes)
    };

    match extracted {
        Some(content) => {
            let line_count = content.lines().count();
            ReadTextFileResult {
                ok: true,
                content: Some(content),
                line_count: Some(line_count),
                is_truncated: Some(false),
                total_bytes: Some(total_bytes),
                error: None,
            }
        }
        None => ReadTextFileResult {
            ok: false,
            content: None,
            line_count: None,
            is_truncated: None,
            total_bytes: Some(total_bytes),
            error: Some("No readable text found in document".into()),
        },
    }
}

fn unique_child_path(parent: &Path, base_name: &str, is_dir: bool) -> PathBuf {
    let candidate = parent.join(base_name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = if is_dir {
        (base_name.to_string(), String::new())
    } else {
        let p = Path::new(base_name);
        let s = p.file_stem().map(|x| x.to_string_lossy().into_owned()).unwrap_or_else(|| base_name.to_string());
        let e = p.extension().map(|x| format!(".{}", x.to_string_lossy())).unwrap_or_default();
        (s, e)
    };
    for i in 2..10_000 {
        let next = parent.join(format!("{} ({}){}", stem, i, ext));
        if !next.exists() {
            return next;
        }
    }
    parent.join(format!("{}_{}{}", stem, Uuid::new_v4(), ext))
}

pub fn create_folder(parent_dir: &str, custom_name: Option<&str>) -> CrudPathResult {
    let parent = Path::new(parent_dir);
    let base_name = custom_name.filter(|s| !s.trim().is_empty()).unwrap_or("New Folder");
    let target = unique_child_path(parent, base_name, true);
    match fs::create_dir_all(&target) {
        Ok(()) => CrudPathResult {
            ok: true,
            name: target.file_name().map(|n| n.to_string_lossy().into_owned()),
            path: Some(target.to_string_lossy().into_owned()),
            new_path: None,
            error: None,
        },
        Err(e) => CrudPathResult {
            ok: false,
            path: None,
            new_path: None,
            name: None,
            error: Some(e.to_string()),
        },
    }
}

pub fn create_file(parent_dir: &str, file_name: Option<&str>, default_content: Option<&str>) -> CrudPathResult {
    let parent = Path::new(parent_dir);
    let base_name = file_name.filter(|s| !s.trim().is_empty()).unwrap_or("Untitled.txt");
    let target = unique_child_path(parent, base_name, false);
    match fs::write(&target, default_content.unwrap_or("")) {
        Ok(()) => CrudPathResult {
            ok: true,
            name: target.file_name().map(|n| n.to_string_lossy().into_owned()),
            path: Some(target.to_string_lossy().into_owned()),
            new_path: None,
            error: None,
        },
        Err(e) => CrudPathResult {
            ok: false,
            path: None,
            new_path: None,
            name: None,
            error: Some(e.to_string()),
        },
    }
}

pub fn rename_item(old_path: &str, new_name: &str) -> CrudPathResult {
    let old = Path::new(old_path);
    let Some(parent) = old.parent() else {
        return CrudPathResult {
            ok: false,
            path: None,
            new_path: None,
            name: None,
            error: Some("Invalid path".into()),
        };
    };
    let target = parent.join(new_name);
    if target == old {
        return CrudPathResult {
            ok: true,
            path: None,
            new_path: Some(old_path.to_string()),
            name: Some(new_name.to_string()),
            error: None,
        };
    }
    match fs::rename(old, &target) {
        Ok(()) => CrudPathResult {
            ok: true,
            path: None,
            new_path: Some(target.to_string_lossy().into_owned()),
            name: Some(new_name.to_string()),
            error: None,
        },
        Err(e) => CrudPathResult {
            ok: false,
            path: None,
            new_path: None,
            name: None,
            error: Some(e.to_string()),
        },
    }
}

pub fn batch_rename(db: &AfmDb, items: &[BatchRenameInput]) -> BatchRenameResult {
    if items.is_empty() {
        return BatchRenameResult {
            ok: true,
            renamed_count: Some(0),
            history_id: None,
            error: None,
        };
    }

    let mut pairs: Vec<RenamePair> = Vec::with_capacity(items.len());
    let mut seen_targets = HashSet::new();

    for item in items {
        let old = Path::new(&item.old_path);
        let Some(parent) = old.parent() else {
            return BatchRenameResult {
                ok: false,
                renamed_count: None,
                history_id: None,
                error: Some(format!("Invalid path: {}", item.old_path)),
            };
        };
        let new_path = parent.join(&item.new_name);
        let new_str = new_path.to_string_lossy().into_owned();
        if !seen_targets.insert(new_str.to_lowercase()) {
            return BatchRenameResult {
                ok: false,
                renamed_count: None,
                history_id: None,
                error: Some(format!("Target collision: {}", new_str)),
            };
        }
        if new_path != old && new_path.exists() {
            return BatchRenameResult {
                ok: false,
                renamed_count: None,
                history_id: None,
                error: Some(format!("Target already exists: {}", new_str)),
            };
        }
        pairs.push(RenamePair {
            old_path: item.old_path.clone(),
            new_path: new_str,
        });
    }

    let mut completed: Vec<RenamePair> = Vec::with_capacity(pairs.len());
    for pair in &pairs {
        if pair.old_path == pair.new_path {
            continue;
        }
        if let Err(e) = fs::rename(&pair.old_path, &pair.new_path) {
            // Roll back already-renamed items
            for done in completed.iter().rev() {
                let _ = fs::rename(&done.new_path, &done.old_path);
            }
            return BatchRenameResult {
                ok: false,
                renamed_count: None,
                history_id: None,
                error: Some(format!("Failed renaming {}: {}", pair.old_path, e)),
            };
        }
        completed.push(pair.clone());
    }

    let history_id = Uuid::new_v4().to_string();
    if let Err(e) = db.record_rename_batch(&history_id, &completed) {
        return BatchRenameResult {
            ok: true,
            renamed_count: Some(completed.len()),
            history_id: None,
            error: Some(format!("Renamed files, but failed recording history: {}", e)),
        };
    }

    BatchRenameResult {
        ok: true,
        renamed_count: Some(completed.len()),
        history_id: Some(history_id),
        error: None,
    }
}

pub fn undo_batch_rename(db: &AfmDb, history_id: Option<&str>) -> UndoRenameResult {
    let batch = match db.get_rename_batch_for_undo(history_id) {
        Ok(Some(b)) => b,
        Ok(None) => {
            return UndoRenameResult {
                ok: false,
                reverted_count: Some(0),
                error: Some("No undoable batch rename history found".into()),
            };
        }
        Err(e) => {
            return UndoRenameResult {
                ok: false,
                reverted_count: Some(0),
                error: Some(e.to_string()),
            };
        }
    };

    let (hid, pairs) = batch;
    let mut reverted = 0usize;
    for pair in &pairs {
        if Path::new(&pair.new_path).exists() {
            if let Err(e) = fs::rename(&pair.new_path, &pair.old_path) {
                return UndoRenameResult {
                    ok: false,
                    reverted_count: Some(reverted),
                    error: Some(format!("Failed reverting {}: {}", pair.new_path, e)),
                };
            }
            reverted += 1;
        }
    }

    let _ = db.mark_rename_batch_reverted(&hid);
    UndoRenameResult {
        ok: true,
        reverted_count: Some(reverted),
        error: None,
    }
}

pub fn delete_items(file_paths: &[String], permanent: bool) -> DeleteResult {
    let mut deleted_count = 0usize;
    let mut errors = Vec::new();

    for p in file_paths {
        let path = Path::new(p);
        if !path.exists() {
            errors.push(format!("Not found: {}", p));
            continue;
        }
        let res = if permanent {
            if path.is_dir() {
                fs::remove_dir_all(path)
            } else {
                fs::remove_file(path)
            }
            .map_err(|e| e.to_string())
        } else {
            trash::delete(path).map_err(|e| e.to_string())
        };

        match res {
            Ok(()) => deleted_count += 1,
            Err(e) => errors.push(format!("{}: {}", p, e)),
        }
    }

    DeleteResult {
        ok: errors.is_empty(),
        deleted_count,
        errors: if errors.is_empty() { None } else { Some(errors) },
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if src_path.is_dir() {
            copy_dir_recursive(&src_path, &dst_path)?;
        } else {
            fs::copy(&src_path, &dst_path)?;
        }
    }
    Ok(())
}

pub fn clipboard_paste(target_dir: &str, source_paths: &[String], operation: &str) -> PasteResult {
    let target = Path::new(target_dir);
    let mut pasted_count = 0usize;
    let mut errors = Vec::new();
    let is_move = operation.eq_ignore_ascii_case("move");

    for src_str in source_paths {
        let src = Path::new(src_str);
        if !src.exists() {
            errors.push(format!("Source missing: {}", src_str));
            continue;
        }
        let Some(name) = src.file_name().map(|n| n.to_string_lossy().into_owned()) else {
            continue;
        };
        let dest = unique_child_path(target, &name, src.is_dir());

        if is_move {
            match fs::rename(src, &dest) {
                Ok(()) => pasted_count += 1,
                Err(_) => {
                    // Cross-volume fallback: copy then remove
                    let copy_res = if src.is_dir() {
                        copy_dir_recursive(src, &dest)
                    } else {
                        fs::copy(src, &dest).map(|_| ())
                    };
                    match copy_res {
                        Ok(()) => {
                            let rm_res = if src.is_dir() {
                                fs::remove_dir_all(src)
                            } else {
                                fs::remove_file(src)
                            };
                            if let Err(e) = rm_res {
                                errors.push(format!("Copied but failed removing {}: {}", src_str, e));
                            } else {
                                pasted_count += 1;
                            }
                        }
                        Err(e) => errors.push(format!("Move failed for {}: {}", src_str, e)),
                    }
                }
            }
        } else {
            let copy_res = if src.is_dir() {
                copy_dir_recursive(src, &dest)
            } else {
                fs::copy(src, &dest).map(|_| ())
            };
            match copy_res {
                Ok(()) => pasted_count += 1,
                Err(e) => errors.push(format!("Copy failed for {}: {}", src_str, e)),
            }
        }
    }

    PasteResult {
        ok: errors.is_empty(),
        pasted_count,
        errors: if errors.is_empty() { None } else { Some(errors) },
    }
}

pub fn duplicate_item(source_path: &str) -> CrudPathResult {
    let src = Path::new(source_path);
    let Some(parent) = src.parent() else {
        return CrudPathResult {
            ok: false,
            path: None,
            new_path: None,
            name: None,
            error: Some("Invalid source path".into()),
        };
    };
    let Some(name) = src.file_name().map(|n| n.to_string_lossy().into_owned()) else {
        return CrudPathResult {
            ok: false,
            path: None,
            new_path: None,
            name: None,
            error: Some("Invalid filename".into()),
        };
    };

    let dest = unique_child_path(parent, &name, src.is_dir());
    let res = if src.is_dir() {
        copy_dir_recursive(src, &dest)
    } else {
        fs::copy(src, &dest).map(|_| ())
    };

    match res {
        Ok(()) => CrudPathResult {
            ok: true,
            path: None,
            new_path: Some(dest.to_string_lossy().into_owned()),
            name: dest.file_name().map(|n| n.to_string_lossy().into_owned()),
            error: None,
        },
        Err(e) => CrudPathResult {
            ok: false,
            path: None,
            new_path: None,
            name: None,
            error: Some(e.to_string()),
        },
    }
}

fn dir_signature(dir_path: &str) -> Option<i64> {
    let meta = fs::metadata(dir_path).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    Some(mtime)
}

/// Watches a directory for modifications using O(1) metadata stat without blocking.
pub fn spawn_dir_watcher(
    dir_path: String,
    cancel: CancellationToken,
    on_change: impl Fn(&str) + Send + Sync + 'static,
) {
    tokio::spawn(async move {
        let mut last_sig = dir_signature(&dir_path);
        let mut ticker = tokio::time::interval(std::time::Duration::from_millis(2000));
        ticker.tick().await;
        loop {
            tokio::select! {
                _ = cancel.cancelled() => break,
                _ = ticker.tick() => {
                    let path_clone = dir_path.clone();
                    let next_sig = tokio::task::spawn_blocking(move || dir_signature(&path_clone))
                        .await
                        .ok()
                        .flatten();
                    if next_sig.is_some() && next_sig != last_sig {
                        last_sig = next_sig;
                        on_change(&dir_path);
                    }
                }
            }
        }
    });
}

pub fn deep_search_dir(dir_path: &str, query: &str, max_results: usize) -> Vec<FsItem> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return vec![];
    }
    let mut results = Vec::new();
    for entry in jwalk::WalkDir::new(dir_path).min_depth(1).skip_hidden(true) {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name().to_string_lossy();
        if !name.to_lowercase().contains(&q) {
            continue;
        }
        if let Some(item) = fs_item_from_path(&entry.path()) {
            results.push(item);
            if results.len() >= max_results {
                break;
            }
        }
    }
    results
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveListResult {
    pub ok: bool,
    pub entries: Vec<String>,
    pub total_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveExtractResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dest_dir: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn list_archive_contents(archive_path: &str) -> ArchiveListResult {
    let mut cmd = std::process::Command::new("tar.exe");
    cmd.args(["-tf", archive_path]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    match cmd.output() {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout);
            let all: Vec<String> = text
                .lines()
                .map(|l| l.trim().to_string())
                .filter(|l| !l.is_empty())
                .collect();
            let total_count = all.len();
            let entries = all.into_iter().take(150).collect();
            ArchiveListResult {
                ok: true,
                entries,
                total_count,
                error: None,
            }
        }
        Ok(out) => ArchiveListResult {
            ok: false,
            entries: vec![],
            total_count: 0,
            error: Some(String::from_utf8_lossy(&out.stderr).into_owned()),
        },
        Err(e) => ArchiveListResult {
            ok: false,
            entries: vec![],
            total_count: 0,
            error: Some(e.to_string()),
        },
    }
}

pub fn extract_archive(archive_path: &str, dest_dir: Option<&str>) -> ArchiveExtractResult {
    let arch = Path::new(archive_path);
    let target_dir = match dest_dir {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => {
            let parent = arch.parent().unwrap_or_else(|| Path::new("."));
            let stem = arch
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Extracted".into());
            unique_child_path(parent, &stem, true)
        }
    };
    if let Err(e) = fs::create_dir_all(&target_dir) {
        return ArchiveExtractResult {
            ok: false,
            dest_dir: None,
            error: Some(e.to_string()),
        };
    }

    let mut cmd = std::process::Command::new("tar.exe");
    cmd.args(["-xf", archive_path, "-C"])
        .arg(&target_dir);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    match cmd.output() {
        Ok(out) if out.status.success() => ArchiveExtractResult {
            ok: true,
            dest_dir: Some(target_dir.to_string_lossy().into_owned()),
            error: None,
        },
        Ok(out) => ArchiveExtractResult {
            ok: false,
            dest_dir: None,
            error: Some(String::from_utf8_lossy(&out.stderr).into_owned()),
        },
        Err(e) => ArchiveExtractResult {
            ok: false,
            dest_dir: None,
            error: Some(e.to_string()),
        },
    }
}

pub fn open_in_terminal(dir_path: &str) -> bool {
    #[cfg(windows)]
    {
        let target = if Path::new(dir_path).is_dir() {
            dir_path.to_string()
        } else {
            Path::new(dir_path)
                .parent()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|| dir_path.to_string())
        };
        return std::process::Command::new("cmd.exe")
            .args(["/C", "start", "powershell.exe", "-NoExit", "-Command", &format!("Set-Location -LiteralPath '{}'", target.replace('\'', "''"))])
            .spawn()
            .is_ok();
    }
    #[cfg(not(windows))]
    {
        let _ = dir_path;
        false
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStatsResult {
    pub ok: bool,
    pub total_bytes: u64,
    pub file_count: usize,
    pub folder_count: usize,
}

pub fn get_folder_stats_recursive(folder_path: &str) -> FolderStatsResult {
    let mut total_bytes = 0u64;
    let mut file_count = 0usize;
    let mut folder_count = 0usize;
    for entry in jwalk::WalkDir::new(folder_path).min_depth(1).skip_hidden(false) {
        let Ok(entry) = entry else { continue };
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            folder_count += 1;
        } else {
            file_count += 1;
            total_bytes += meta.len();
        }
    }
    FolderStatsResult {
        ok: true,
        total_bytes,
        file_count,
        folder_count,
    }
}

pub fn check_paste_conflicts(target_dir: &str, source_paths: &[String]) -> Vec<String> {
    let target = Path::new(target_dir);
    let mut conflicts = Vec::new();
    for s in source_paths {
        let src = Path::new(s);
        if let Some(name) = src.file_name().map(|n| n.to_string_lossy().into_owned()) {
            let dest = target.join(&name);
            if dest.exists() && dest != src {
                conflicts.push(name);
            }
        }
    }
    conflicts
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteProgressPayload {
    pub current: usize,
    pub total: usize,
    pub file_name: String,
    pub percent: u8,
}

pub fn clipboard_paste_with_options(
    db: &AfmDb,
    target_dir: &str,
    source_paths: &[String],
    operation: &str,
    conflict_mode: &str, // "rename" | "overwrite" | "skip"
    on_progress: impl Fn(PasteProgressPayload),
) -> PasteResult {
    let target = Path::new(target_dir);
    let mut pasted_count = 0usize;
    let mut errors = Vec::new();
    let is_move = operation.eq_ignore_ascii_case("move");
    let total = source_paths.len();

    for (idx, src_str) in source_paths.iter().enumerate() {
        let src = Path::new(src_str);
        if !src.exists() {
            errors.push(format!("Source missing: {}", src_str));
            continue;
        }
        let Some(name) = src.file_name().map(|n| n.to_string_lossy().into_owned()) else {
            continue;
        };

        let pct = (((idx + 1) * 100) / total.max(1)).min(100) as u8;
        on_progress(PasteProgressPayload {
            current: idx + 1,
            total,
            file_name: name.clone(),
            percent: pct,
        });

        let candidate = target.join(&name);
        let dest = if candidate.exists() && candidate != src {
            match conflict_mode {
                "skip" => continue,
                "overwrite" => {
                    if candidate.is_dir() {
                        let _ = fs::remove_dir_all(&candidate);
                    } else {
                        let _ = fs::remove_file(&candidate);
                    }
                    candidate
                }
                _ => unique_child_path(target, &name, src.is_dir()),
            }
        } else {
            candidate
        };

        if is_move {
            match fs::rename(src, &dest) {
                Ok(()) => {
                    let _ = db.record_file_op("move", src_str, &dest.to_string_lossy());
                    pasted_count += 1;
                }
                Err(_) => {
                    let copy_res = if src.is_dir() {
                        copy_dir_recursive(src, &dest)
                    } else {
                        fs::copy(src, &dest).map(|_| ())
                    };
                    match copy_res {
                        Ok(()) => {
                            let rm_res = if src.is_dir() {
                                fs::remove_dir_all(src)
                            } else {
                                fs::remove_file(src)
                            };
                            if let Err(e) = rm_res {
                                errors.push(format!("Copied but failed removing {}: {}", src_str, e));
                            } else {
                                let _ = db.record_file_op("move", src_str, &dest.to_string_lossy());
                                pasted_count += 1;
                            }
                        }
                        Err(e) => errors.push(format!("Move failed for {}: {}", src_str, e)),
                    }
                }
            }
        } else {
            let copy_res = if src.is_dir() {
                copy_dir_recursive(src, &dest)
            } else {
                fs::copy(src, &dest).map(|_| ())
            };
            match copy_res {
                Ok(()) => {
                    let _ = db.record_file_op("copy", src_str, &dest.to_string_lossy());
                    pasted_count += 1;
                }
                Err(e) => errors.push(format!("Copy failed for {}: {}", src_str, e)),
            }
        }
    }

    PasteResult {
        ok: errors.is_empty(),
        pasted_count,
        errors: if errors.is_empty() { None } else { Some(errors) },
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoFileOpResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub op_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn undo_last_file_op(db: &AfmDb) -> UndoFileOpResult {
    let op = match db.get_last_file_op() {
        Ok(Some(o)) => o,
        Ok(None) => {
            return UndoFileOpResult {
                ok: false,
                op_type: None,
                error: Some("Nothing to undo".into()),
            };
        }
        Err(e) => {
            return UndoFileOpResult {
                ok: false,
                op_type: None,
                error: Some(e.to_string()),
            };
        }
    };

    let res = match op.op_type.as_str() {
        "move" | "rename" => fs::rename(&op.dst_path, &op.src_path).map_err(|e| e.to_string()),
        "copy" | "create_folder" | "create_file" => {
            let p = Path::new(&op.dst_path);
            if p.exists() {
                trash::delete(p).map_err(|e| e.to_string())
            } else {
                Ok(())
            }
        }
        _ => Err("Unsupported undo operation".into()),
    };

    match res {
        Ok(()) => {
            let _ = db.mark_file_op_reverted(op.id);
            UndoFileOpResult {
                ok: true,
                op_type: Some(op.op_type),
                error: None,
            }
        }
        Err(e) => UndoFileOpResult {
            ok: false,
            op_type: Some(op.op_type),
            error: Some(e),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_list_dir_and_batch_rename_undo() {
        let tmp = std::env::temp_dir().join(format!("afm_fs_test_{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let f1 = tmp.join("a.txt");
        let f2 = tmp.join("b.txt");
        fs::write(&f1, "hello").unwrap();
        fs::write(&f2, "world").unwrap();

        let (tx, mut rx) = mpsc::channel(8);
        let total = list_dir_stream(tmp.to_string_lossy().into_owned(), tx, CancellationToken::new())
            .await
            .unwrap();
        assert_eq!(total, 2);
        let chunk = rx.recv().await.unwrap();
        assert_eq!(chunk.len(), 2);
        assert_eq!(chunk[0].ext, "txt");

        let db = AfmDb::open_in_memory().unwrap();
        let res = batch_rename(
            &db,
            &[
                BatchRenameInput {
                    old_path: f1.to_string_lossy().into_owned(),
                    new_name: "a_renamed.txt".into(),
                },
                BatchRenameInput {
                    old_path: f2.to_string_lossy().into_owned(),
                    new_name: "b_renamed.txt".into(),
                },
            ],
        );
        assert!(res.ok);
        assert_eq!(res.renamed_count, Some(2));
        assert!(tmp.join("a_renamed.txt").exists());
        assert!(!f1.exists());

        let undo = undo_batch_rename(&db, res.history_id.as_deref());
        assert!(undo.ok);
        assert_eq!(undo.reverted_count, Some(2));
        assert!(f1.exists());
        assert!(f2.exists());

        let _ = fs::remove_dir_all(&tmp);
    }
}
