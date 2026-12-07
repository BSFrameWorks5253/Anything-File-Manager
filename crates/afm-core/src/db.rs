use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Mutex poisoned")]
    Poisoned,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailCacheEntry {
    pub file_path: String,
    pub mtime: i64,
    pub file_size: i64,
    pub thumb_path: String,
    pub duration_sec: Option<f64>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub last_used_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenamePair {
    pub old_path: String,
    pub new_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderAnalyticsRow {
    pub folder_path: String,
    pub production_stage: String,
    pub total_files: i64,
    pub total_bytes: i64,
    pub photo_count: i64,
    pub video_count: i64,
    pub prproj_count: i64,
    pub psd_count: i64,
    pub last_scanned_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSyncRunRow {
    pub run_id: String,
    pub source_dir: String,
    pub backup_dir: String,
    pub matched_count: i64,
    pub missing_count: i64,
    pub mismatch_count: i64,
    pub status: String,
    pub checked_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FuzzyIndexEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub visit_count: i64,
    pub last_seen_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOpHistoryEntry {
    pub id: i64,
    pub op_type: String,
    pub src_path: String,
    pub dst_path: String,
    pub created_at: i64,
}

#[derive(Clone)]
pub struct AfmDb {
    conn: Arc<Mutex<Connection>>,
    pub app_data_dir: PathBuf,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn default_app_data_dir() -> PathBuf {
    if let Some(local) = dirs::data_local_dir() {
        return local.join("AnythingFileManager");
    }
    PathBuf::from(".").join("AnythingFileManager")
}

impl AfmDb {
    pub fn open_default() -> Result<Self, DbError> {
        let dir = default_app_data_dir();
        std::fs::create_dir_all(&dir)?;
        let db_path = dir.join("afm_cache.db");
        Self::open_at(db_path, dir)
    }

    pub fn open_at(db_path: impl AsRef<Path>, app_data_dir: PathBuf) -> Result<Self, DbError> {
        if let Some(parent) = db_path.as_ref().parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(db_path)?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
            app_data_dir,
        };
        db.init_db()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
            app_data_dir: std::env::temp_dir().join("afm_test_cache"),
        };
        db.init_db()?;
        Ok(db)
    }

    fn init_db(&self) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -32000;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS schema_version (
                version    INTEGER PRIMARY KEY,
                applied_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS file_tags (
                file_path   TEXT PRIMARY KEY,
                parent_dir  TEXT NOT NULL,
                tag_color   TEXT NOT NULL,
                updated_at  INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_file_tags_parent ON file_tags(parent_dir);

            CREATE TABLE IF NOT EXISTS thumbnail_cache (
                file_path    TEXT PRIMARY KEY,
                mtime        INTEGER NOT NULL,
                file_size    INTEGER NOT NULL,
                thumb_path   TEXT NOT NULL,
                duration_sec REAL,
                width        INTEGER,
                height       INTEGER,
                last_used_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_thumb_last_used ON thumbnail_cache(last_used_at);

            CREATE TABLE IF NOT EXISTS rename_batches (
                history_id   TEXT PRIMARY KEY,
                created_at   INTEGER NOT NULL,
                item_count   INTEGER NOT NULL,
                reverted     INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS rename_items (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                history_id   TEXT NOT NULL REFERENCES rename_batches(history_id) ON DELETE CASCADE,
                old_path     TEXT NOT NULL,
                new_path     TEXT NOT NULL,
                seq_order    INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_rename_items_batch ON rename_items(history_id, seq_order);

            CREATE TABLE IF NOT EXISTS folder_analytics (
                folder_path       TEXT PRIMARY KEY,
                production_stage  TEXT NOT NULL DEFAULT 'ingest',
                total_files       INTEGER NOT NULL DEFAULT 0,
                total_bytes       INTEGER NOT NULL DEFAULT 0,
                photo_count       INTEGER NOT NULL DEFAULT 0,
                video_count       INTEGER NOT NULL DEFAULT 0,
                prproj_count      INTEGER NOT NULL DEFAULT 0,
                psd_count         INTEGER NOT NULL DEFAULT 0,
                last_scanned_at   INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS backup_sync_runs (
                run_id         TEXT PRIMARY KEY,
                source_dir     TEXT NOT NULL,
                backup_dir     TEXT NOT NULL,
                matched_count  INTEGER NOT NULL,
                missing_count  INTEGER NOT NULL,
                mismatch_count INTEGER NOT NULL,
                status         TEXT NOT NULL,
                checked_at     INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_backup_sync_source ON backup_sync_runs(source_dir, checked_at DESC);

            CREATE TABLE IF NOT EXISTS fuzzy_index (
                path         TEXT PRIMARY KEY,
                name         TEXT NOT NULL,
                is_dir       INTEGER NOT NULL,
                visit_count  INTEGER NOT NULL DEFAULT 1,
                last_seen_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_fuzzy_name ON fuzzy_index(name);

            CREATE TABLE IF NOT EXISTS file_op_history (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                op_type    TEXT NOT NULL,
                src_path   TEXT NOT NULL,
                dst_path   TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                reverted   INTEGER NOT NULL DEFAULT 0
            );
            ",
        )?;

        conn.execute(
            "INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (1, ?1)",
            params![now_millis()],
        )?;
        Ok(())
    }

    // ── File Tags ──────────────────────────────────────────────────────────
    pub fn get_all_file_tags(&self) -> Result<HashMap<String, String>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        let mut stmt = conn.prepare("SELECT file_path, tag_color FROM file_tags")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        let mut map = HashMap::new();
        for row in rows {
            let (p, c) = row?;
            map.insert(p, c);
        }
        Ok(map)
    }

    pub fn set_file_tag(&self, file_path: &str, tag_color: Option<&str>) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        match tag_color {
            Some(color) if !color.trim().is_empty() => {
                let parent_dir = Path::new(file_path)
                    .parent()
                    .map(|p| p.to_string_lossy().into_owned())
                    .unwrap_or_default();
                conn.execute(
                    "INSERT INTO file_tags (file_path, parent_dir, tag_color, updated_at)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(file_path) DO UPDATE SET
                        parent_dir = excluded.parent_dir,
                        tag_color = excluded.tag_color,
                        updated_at = excluded.updated_at",
                    params![file_path, parent_dir, color, now_millis()],
                )?;
            }
            _ => {
                conn.execute(
                    "DELETE FROM file_tags WHERE file_path = ?1",
                    params![file_path],
                )?;
            }
        }
        Ok(())
    }

    // ── Thumbnail Cache ────────────────────────────────────────────────────
    pub fn get_thumbnail_cache(&self, file_path: &str) -> Result<Option<ThumbnailCacheEntry>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        let row = conn
            .query_row(
                "SELECT file_path, mtime, file_size, thumb_path, duration_sec, width, height, last_used_at
                 FROM thumbnail_cache WHERE file_path = ?1",
                params![file_path],
                |r| {
                    Ok(ThumbnailCacheEntry {
                        file_path: r.get(0)?,
                        mtime: r.get(1)?,
                        file_size: r.get(2)?,
                        thumb_path: r.get(3)?,
                        duration_sec: r.get(4)?,
                        width: r.get(5)?,
                        height: r.get(6)?,
                        last_used_at: r.get(7)?,
                    })
                },
            )
            .optional()?;
        Ok(row)
    }

    pub fn upsert_thumbnail_cache(&self, entry: &ThumbnailCacheEntry) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "INSERT INTO thumbnail_cache (file_path, mtime, file_size, thumb_path, duration_sec, width, height, last_used_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(file_path) DO UPDATE SET
                mtime = excluded.mtime,
                file_size = excluded.file_size,
                thumb_path = excluded.thumb_path,
                duration_sec = excluded.duration_sec,
                width = excluded.width,
                height = excluded.height,
                last_used_at = excluded.last_used_at",
            params![
                entry.file_path,
                entry.mtime,
                entry.file_size,
                entry.thumb_path,
                entry.duration_sec,
                entry.width,
                entry.height,
                entry.last_used_at
            ],
        )?;
        Ok(())
    }

    // ── Rename History ─────────────────────────────────────────────────────
    pub fn record_rename_batch(&self, history_id: &str, items: &[RenamePair]) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO rename_batches (history_id, created_at, item_count, reverted) VALUES (?1, ?2, ?3, 0)",
            params![history_id, now_millis(), items.len() as i64],
        )?;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO rename_items (history_id, old_path, new_path, seq_order) VALUES (?1, ?2, ?3, ?4)",
            )?;
            for (idx, item) in items.iter().enumerate() {
                stmt.execute(params![history_id, item.old_path, item.new_path, idx as i64])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get_rename_batch_for_undo(
        &self,
        history_id: Option<&str>,
    ) -> Result<Option<(String, Vec<RenamePair>)>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        let target_id: Option<String> = match history_id {
            Some(id) if !id.is_empty() => conn
                .query_row(
                    "SELECT history_id FROM rename_batches WHERE history_id = ?1 AND reverted = 0",
                    params![id],
                    |r| r.get(0),
                )
                .optional()?,
            _ => conn
                .query_row(
                    "SELECT history_id FROM rename_batches WHERE reverted = 0 ORDER BY created_at DESC LIMIT 1",
                    [],
                    |r| r.get(0),
                )
                .optional()?,
        };

        let Some(hid) = target_id else {
            return Ok(None);
        };

        let mut stmt = conn.prepare(
            "SELECT old_path, new_path FROM rename_items WHERE history_id = ?1 ORDER BY seq_order DESC",
        )?;
        let rows = stmt.query_map(params![&hid], |r| {
            Ok(RenamePair {
                old_path: r.get(0)?,
                new_path: r.get(1)?,
            })
        })?;
        let mut pairs = Vec::new();
        for r in rows {
            pairs.push(r?);
        }
        Ok(Some((hid, pairs)))
    }

    pub fn mark_rename_batch_reverted(&self, history_id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "UPDATE rename_batches SET reverted = 1 WHERE history_id = ?1",
            params![history_id],
        )?;
        Ok(())
    }

    // ── Folder Analytics & Stage ───────────────────────────────────────────
    pub fn get_folder_stage(&self, folder_path: &str) -> Result<Option<String>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        let stage = conn
            .query_row(
                "SELECT production_stage FROM folder_analytics WHERE folder_path = ?1",
                params![folder_path],
                |r| r.get(0),
            )
            .optional()?;
        Ok(stage)
    }

    pub fn set_folder_stage(&self, folder_path: &str, stage: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "INSERT INTO folder_analytics (folder_path, production_stage, last_scanned_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(folder_path) DO UPDATE SET
                production_stage = excluded.production_stage,
                last_scanned_at = excluded.last_scanned_at",
            params![folder_path, stage, now_millis()],
        )?;
        Ok(())
    }

    pub fn upsert_folder_analytics(&self, row: &FolderAnalyticsRow) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "INSERT INTO folder_analytics (folder_path, production_stage, total_files, total_bytes, photo_count, video_count, prproj_count, psd_count, last_scanned_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(folder_path) DO UPDATE SET
                production_stage = excluded.production_stage,
                total_files = excluded.total_files,
                total_bytes = excluded.total_bytes,
                photo_count = excluded.photo_count,
                video_count = excluded.video_count,
                prproj_count = excluded.prproj_count,
                psd_count = excluded.psd_count,
                last_scanned_at = excluded.last_scanned_at",
            params![
                row.folder_path,
                row.production_stage,
                row.total_files,
                row.total_bytes,
                row.photo_count,
                row.video_count,
                row.prproj_count,
                row.psd_count,
                row.last_scanned_at
            ],
        )?;
        Ok(())
    }

    // ── Backup Sync Runs ───────────────────────────────────────────────────
    pub fn record_backup_sync_run(&self, run: &BackupSyncRunRow) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "INSERT INTO backup_sync_runs (run_id, source_dir, backup_dir, matched_count, missing_count, mismatch_count, status, checked_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                run.run_id,
                run.source_dir,
                run.backup_dir,
                run.matched_count,
                run.missing_count,
                run.mismatch_count,
                run.status,
                run.checked_at
            ],
        )?;
        Ok(())
    }

    // ── Fuzzy Index ────────────────────────────────────────────────────────
    pub fn record_fuzzy_visit(&self, path: &str, name: &str, is_dir: bool) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "INSERT INTO fuzzy_index (path, name, is_dir, visit_count, last_seen_at)
             VALUES (?1, ?2, ?3, 1, ?4)
             ON CONFLICT(path) DO UPDATE SET
                visit_count = fuzzy_index.visit_count + 1,
                last_seen_at = excluded.last_seen_at",
            params![path, name, if is_dir { 1 } else { 0 }, now_millis()],
        )?;
        Ok(())
    }

    pub fn index_fuzzy_batch(&self, entries: &[(String, String, bool)]) -> Result<(), DbError> {
        if entries.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        let tx = conn.transaction()?;
        let ts = now_millis();
        {
            let mut stmt = tx.prepare(
                "INSERT INTO fuzzy_index (path, name, is_dir, visit_count, last_seen_at)
                 VALUES (?1, ?2, ?3, 0, ?4)
                 ON CONFLICT(path) DO UPDATE SET last_seen_at = excluded.last_seen_at",
            )?;
            for (path, name, is_dir) in entries.iter().take(500) {
                stmt.execute(params![path, name, if *is_dir { 1 } else { 0 }, ts])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn search_fuzzy_index(&self, query: &str, limit: usize) -> Result<Vec<FuzzyIndexEntry>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        let pattern = format!("%{}%", query.trim());
        let mut stmt = conn.prepare(
            "SELECT path, name, is_dir, visit_count, last_seen_at
             FROM fuzzy_index
             WHERE name LIKE ?1 OR path LIKE ?1
             ORDER BY visit_count DESC, last_seen_at DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![pattern, limit as i64], |r| {
            Ok(FuzzyIndexEntry {
                path: r.get(0)?,
                name: r.get(1)?,
                is_dir: r.get::<_, i64>(2)? != 0,
                visit_count: r.get(3)?,
                last_seen_at: r.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    // ── File Op Undo Stack ─────────────────────────────────────────────────
    pub fn record_file_op(&self, op_type: &str, src_path: &str, dst_path: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "INSERT INTO file_op_history (op_type, src_path, dst_path, created_at, reverted)
             VALUES (?1, ?2, ?3, ?4, 0)",
            params![op_type, src_path, dst_path, now_millis()],
        )?;
        Ok(())
    }

    pub fn get_last_file_op(&self) -> Result<Option<FileOpHistoryEntry>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.query_row(
            "SELECT id, op_type, src_path, dst_path, created_at
             FROM file_op_history WHERE reverted = 0 ORDER BY id DESC LIMIT 1",
            [],
            |r| {
                Ok(FileOpHistoryEntry {
                    id: r.get(0)?,
                    op_type: r.get(1)?,
                    src_path: r.get(2)?,
                    dst_path: r.get(3)?,
                    created_at: r.get(4)?,
                })
            },
        )
        .optional()
        .map_err(DbError::from)
    }

    pub fn mark_file_op_reverted(&self, id: i64) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Poisoned)?;
        conn.execute(
            "UPDATE file_op_history SET reverted = 1 WHERE id = ?1",
            params![id],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_db_tags_and_rename_undo() {
        let db = AfmDb::open_in_memory().expect("open in-memory db");
        db.set_file_tag("D:\\Media\\clip.mp4", Some("red")).unwrap();
        let tags = db.get_all_file_tags().unwrap();
        assert_eq!(tags.get("D:\\Media\\clip.mp4").map(|s| s.as_str()), Some("red"));

        db.set_file_tag("D:\\Media\\clip.mp4", None).unwrap();
        let tags_after = db.get_all_file_tags().unwrap();
        assert!(tags_after.is_empty());

        let pairs = vec![
            RenamePair {
                old_path: "D:\\a.jpg".into(),
                new_path: "D:\\b.jpg".into(),
            },
            RenamePair {
                old_path: "D:\\c.jpg".into(),
                new_path: "D:\\d.jpg".into(),
            },
        ];
        db.record_rename_batch("batch-1", &pairs).unwrap();
        let (hid, loaded) = db.get_rename_batch_for_undo(None).unwrap().unwrap();
        assert_eq!(hid, "batch-1");
        assert_eq!(loaded.len(), 2);
        // Reverse order for undo
        assert_eq!(loaded[0].old_path, "D:\\c.jpg");
        db.mark_rename_batch_reverted(&hid).unwrap();
        assert!(db.get_rename_batch_for_undo(None).unwrap().is_none());
    }
}
