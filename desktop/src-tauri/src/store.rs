use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const LOCAL_USER: &str = "local_user";
const FALLBACK_QUOTA: i64 = 15 * 1024 * 1024 * 1024;

#[derive(Clone)]
pub struct NodeRow {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub kind: String,
    pub mime_type: String,
    pub size: i64,
    pub is_starred: i64,
    pub is_trashed: i64,
    pub trashed_at: Option<String>,
    pub original_parent_id: Option<String>,
    pub notes: Option<String>,
    pub archive_entries: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

pub struct Store {
    conn: Connection,
    data_dir: PathBuf,
}

impl Store {
    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
        fs::create_dir_all(data_dir.join("storage")).map_err(|e| e.to_string())?;
        fs::create_dir_all(data_dir.join("tmp")).map_err(|e| e.to_string())?;
        let conn = Connection::open(data_dir.join("filehub.db")).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE IF NOT EXISTS users (
               id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE,
               display_name TEXT NOT NULL, password_hash TEXT NOT NULL,
               password_salt TEXT NOT NULL, created_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS nodes (
               id TEXT PRIMARY KEY, user_id TEXT NOT NULL, parent_id TEXT,
               name TEXT NOT NULL, kind TEXT NOT NULL, mime_type TEXT NOT NULL,
               size INTEGER NOT NULL DEFAULT 0, is_starred INTEGER NOT NULL DEFAULT 0,
               is_trashed INTEGER NOT NULL DEFAULT 0, trashed_at TEXT,
               original_parent_id TEXT, notes TEXT, archive_entries TEXT,
               created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE INDEX IF NOT EXISTS idx_nodes_user_parent ON nodes(user_id, parent_id);
             CREATE INDEX IF NOT EXISTS idx_nodes_user_trashed ON nodes(user_id, is_trashed);
             CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )
        .map_err(|e| e.to_string())?;
        let store = Self { conn, data_dir };
        store.ensure_default_user()?;
        Ok(store)
    }

    fn ensure_default_user(&self) -> Result<(), String> {
        let tx = self.conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let existing_id: Option<String> = tx
            .query_row(
                "SELECT id FROM users WHERE id = ?1 OR username = ?2 LIMIT 1",
                params![LOCAL_USER, LOCAL_USER],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        match existing_id {
            None => {
                tx.execute(
                    "INSERT INTO users (id,username,display_name,password_hash,password_salt,created_at)
                     VALUES (?1,'local_user','本地用户','','',?2)",
                    params![LOCAL_USER, now()],
                )
                .map_err(|e| e.to_string())?;
            }
            Some(id) if id == LOCAL_USER => {}
            Some(old_id) => {
                tx.execute("UPDATE users SET id = ?1 WHERE id = ?2", params![LOCAL_USER, old_id])
                    .map_err(|e| e.to_string())?;
                tx.execute("UPDATE nodes SET user_id = ?1 WHERE user_id = ?2", params![LOCAL_USER, old_id])
                    .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    fn storage_path(&self, node_id: &str) -> PathBuf {
        self.data_dir.join("storage").join(node_id)
    }

    fn tmp_dir(&self) -> PathBuf {
        self.data_dir.join("tmp")
    }

    fn get_row(&self, id: &str) -> Option<NodeRow> {
        self.conn
            .query_row(
                "SELECT id,parent_id,name,kind,mime_type,size,is_starred,is_trashed,
                        trashed_at,original_parent_id,notes,archive_entries,created_at,updated_at
                 FROM nodes WHERE user_id = ?1 AND id = ?2",
                params![LOCAL_USER, id],
                row_to_node,
            )
            .optional()
            .ok()
            .flatten()
    }

    fn all_rows(&self) -> Vec<NodeRow> {
        let mut stmt = match self.conn.prepare(
            "SELECT id,parent_id,name,kind,mime_type,size,is_starred,is_trashed,
                    trashed_at,original_parent_id,notes,archive_entries,created_at,updated_at
             FROM nodes WHERE user_id = ?1",
        ) {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        stmt.query_map(params![LOCAL_USER], row_to_node)
            .ok()
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default()
    }

    fn children_of(&self, parent_id: Option<&str>) -> Vec<NodeRow> {
        let mut stmt = match self.conn.prepare(
            "SELECT id,parent_id,name,kind,mime_type,size,is_starred,is_trashed,
                    trashed_at,original_parent_id,notes,archive_entries,created_at,updated_at
             FROM nodes WHERE user_id = ?1 AND parent_id IS ?2 AND is_trashed = 0",
        ) {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        stmt.query_map(params![LOCAL_USER, parent_id], row_to_node)
            .ok()
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default()
    }

    fn insert_node(
        &self,
        parent_id: Option<&str>,
        name: &str,
        kind: &str,
        mime_type: &str,
        size: i64,
        archive_entries: Option<&str>,
    ) -> Result<NodeRow, String> {
        let id = uuid::Uuid::new_v4().to_string();
        let stamp = now();
        self.conn
            .execute(
                "INSERT INTO nodes (id,user_id,parent_id,name,kind,mime_type,size,archive_entries,created_at,updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![
                    id,
                    LOCAL_USER,
                    parent_id,
                    name,
                    kind,
                    mime_type,
                    size,
                    archive_entries,
                    stamp,
                    stamp
                ],
            )
            .map_err(|e| e.to_string())?;
        self.get_row(&id).ok_or_else(|| "创建节点失败".into())
    }

    fn unique_name(&self, parent_id: Option<&str>, desired: &str, exclude_id: Option<&str>) -> String {
        let taken: Vec<String> = self
            .all_rows()
            .into_iter()
            .filter(|r| r.parent_id.as_deref() == parent_id && exclude_id != Some(r.id.as_str()))
            .map(|r| r.name.to_lowercase())
            .collect();
        let clean = desired.trim();
        let clean = if clean.is_empty() { "未命名" } else { clean };
        if !taken.iter().any(|n| n == &clean.to_lowercase()) {
            return clean.to_string();
        }
        let dot = clean.rfind('.');
        let (base, ext) = match dot {
            Some(i) if i > 0 => (&clean[..i], &clean[i..]),
            _ => (clean, ""),
        };
        let mut counter = 2;
        loop {
            let candidate = format!("{} {}{}", base, counter, ext);
            if !taken.iter().any(|n| n == &candidate.to_lowercase()) {
                return candidate;
            }
            counter += 1;
        }
    }

    fn row_to_value(&self, row: &NodeRow) -> Value {
        let extension = if row.kind == "file" {
            get_extension(&row.name).map(Value::String).unwrap_or(Value::Null)
        } else {
            Value::Null
        };
        let archive_entries = row
            .archive_entries
            .as_deref()
            .and_then(|s| serde_json::from_str::<Value>(s).ok())
            .unwrap_or(Value::Null);
        json!({
            "id": row.id,
            "name": row.name,
            "kind": row.kind,
            "parentId": row.parent_id,
            "extension": extension,
            "mimeType": row.mime_type,
            "size": row.size,
            "createdAt": row.created_at,
            "updatedAt": row.updated_at,
            "isStarred": row.is_starred != 0,
            "isTrashed": row.is_trashed != 0,
            "trashedAt": row.trashed_at,
            "originalParentId": row.original_parent_id,
            "permissions": if row.kind == "folder" { "rwxr-xr-x" } else { "rw-r--r--" },
            "owner": "local_user",
            "notes": row.notes,
            "archiveEntries": if archive_entries.is_null() { Value::Null } else { archive_entries },
        })
    }

    fn sort_rows(&self, rows: &mut Vec<NodeRow>, sort_by: Option<&str>, sort_order: Option<&str>) {
        let desc = sort_order == Some("desc");
        rows.sort_by(|a, b| {
            if a.kind != b.kind {
                return if a.kind == "folder" {
                    std::cmp::Ordering::Less
                } else {
                    std::cmp::Ordering::Greater
                };
            }
            let ord = match sort_by.unwrap_or("") {
                "size" => a.size.cmp(&b.size),
                "updatedAt" => a.updated_at.cmp(&b.updated_at),
                "kind" => {
                    let ka = if a.kind == "file" { get_extension(&a.name).unwrap_or_default() } else { a.kind.clone() };
                    let kb = if b.kind == "file" { get_extension(&b.name).unwrap_or_default() } else { b.kind.clone() };
                    ka.to_lowercase().cmp(&kb.to_lowercase())
                }
                _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
            };
            if desc { ord.reverse() } else { ord }
        });
    }

    fn descendant_ids(&self, roots: &[String]) -> Vec<String> {
        let rows = self.all_rows();
        let mut set: Vec<String> = roots.to_vec();
        let mut changed = true;
        while changed {
            changed = false;
            for row in &rows {
                if let Some(parent) = &row.parent_id {
                    if set.contains(parent) && !set.contains(&row.id) {
                        set.push(row.id.clone());
                        changed = true;
                    }
                }
            }
        }
        set
    }

    fn write_storage(&self, node_id: &str, data: &[u8]) -> Result<(), String> {
        let target = self.storage_path(node_id);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(target, data).map_err(|e| e.to_string())
    }

    fn read_storage(&self, node_id: &str) -> Vec<u8> {
        fs::read(self.storage_path(node_id)).unwrap_or_default()
    }

    fn clone_subtree(&self, source_id: &str, target_parent: Option<&str>, name_override: Option<&str>) -> Option<NodeRow> {
        let source = self.get_row(source_id)?;
        let name = self.unique_name(target_parent, name_override.unwrap_or(&source.name), None);
        let created = self
            .insert_node(
                target_parent,
                &name,
                &source.kind,
                &source.mime_type,
                source.size,
                source.archive_entries.as_deref(),
            )
            .ok()?;
        if source.kind == "file" {
            let data = self.read_storage(&source.id);
            if !data.is_empty() {
                let _ = self.write_storage(&created.id, &data);
            }
        } else {
            let children = self.children_of(Some(&source.id));
            for child in children {
                self.clone_subtree(&child.id, Some(&created.id), None);
            }
        }
        Some(created)
    }

    // ---------- 公共操作 ----------

    pub fn list_directory(
        &self,
        parent_id: Option<&str>,
        special: Option<&str>,
        search: Option<&str>,
        sort_by: Option<&str>,
        sort_order: Option<&str>,
    ) -> Vec<Value> {
        let mut rows = if let Some(q) = search.filter(|s| !s.trim().is_empty()) {
            let needle = q.trim().to_lowercase();
            self.all_rows()
                .into_iter()
                .filter(|r| {
                    r.is_trashed == 0
                        && (r.name.to_lowercase().contains(&needle)
                            || r.notes.as_deref().unwrap_or("").to_lowercase().contains(&needle))
                })
                .collect()
        } else {
            match special.unwrap_or("") {
                "trash" => self.all_rows().into_iter().filter(|r| r.is_trashed != 0).collect(),
                "starred" => self
                    .all_rows()
                    .into_iter()
                    .filter(|r| r.is_trashed == 0 && r.is_starred != 0)
                    .collect(),
                "recents" => self
                    .all_rows()
                    .into_iter()
                    .filter(|r| r.is_trashed == 0 && r.kind == "file")
                    .collect(),
                _ => self.children_of(parent_id),
            }
        };
        if special == Some("recents") && sort_by.is_none() {
            rows.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        } else {
            self.sort_rows(&mut rows, sort_by, sort_order);
        }
        rows.iter().map(|r| self.row_to_value(r)).collect()
    }

    pub fn get_node(&self, id: &str) -> Option<Value> {
        self.get_row(id).map(|r| self.row_to_value(&r))
    }

    pub fn get_path(&self, id: &str) -> Vec<Value> {
        let mut chain = Vec::new();
        let mut cursor = self.get_row(id);
        let mut guard = 0;
        while let Some(row) = cursor {
            chain.push(self.row_to_value(&row));
            cursor = row.parent_id.and_then(|p| self.get_row(&p));
            guard += 1;
            if guard > 64 {
                break;
            }
        }
        chain.reverse();
        chain
    }

    pub fn get_tree(&self) -> Vec<Value> {
        let mut rows: Vec<NodeRow> = self
            .all_rows()
            .into_iter()
            .filter(|r| r.kind == "folder" && r.is_trashed == 0)
            .collect();
        rows.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        rows.iter().map(|r| self.row_to_value(r)).collect()
    }

    pub fn get_content(&self, id: &str) -> Result<Value, String> {
        let row = self.get_row(id).ok_or_else(|| "文件不存在".to_string())?;
        if row.kind == "folder" {
            return Ok(json!({
                "nodeId": row.id, "content": "", "encoding": "utf-8",
                "mimeType": row.mime_type, "updatedAt": row.updated_at
            }));
        }
        let data = self.read_storage(id);
        if is_text_mime(&row.mime_type) {
            Ok(json!({
                "nodeId": row.id,
                "content": String::from_utf8_lossy(&data).to_string(),
                "encoding": "utf-8",
                "mimeType": row.mime_type,
                "updatedAt": row.updated_at
            }))
        } else {
            use base64::Engine;
            let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
            Ok(json!({
                "nodeId": row.id,
                "content": format!("data:{};base64,{}", row.mime_type, b64),
                "encoding": "data-url",
                "mimeType": row.mime_type,
                "updatedAt": row.updated_at
            }))
        }
    }

    pub fn save_content(&self, id: &str, content: &str, encoding: &str) -> Result<Value, String> {
        let row = self.get_row(id).ok_or_else(|| "文件不存在".to_string())?;
        let data = if encoding == "data-url" {
            let b64 = content.split(',').last().unwrap_or("");
            use base64::Engine;
            base64::engine::general_purpose::STANDARD
                .decode(b64)
                .map_err(|e| e.to_string())?
        } else {
            content.as_bytes().to_vec()
        };
        self.write_storage(id, &data)?;
        let sniffed = sniff_mime(&data);
        let mime = sniffed.unwrap_or_else(|| row.mime_type.clone());
        self.conn
            .execute(
                "UPDATE nodes SET size = ?1, mime_type = ?2, updated_at = ?3 WHERE id = ?4",
                params![data.len() as i64, mime, now(), id],
            )
            .map_err(|e| e.to_string())?;
        self.get_node(id).ok_or_else(|| "文件不存在".into())
    }

    pub fn create_folder(&self, parent_id: Option<&str>, name: &str) -> Result<Value, String> {
        let unique = self.unique_name(parent_id, name, None);
        let row = self.insert_node(parent_id, &unique, "folder", "inode/directory", 0, None)?;
        Ok(self.row_to_value(&row))
    }

    pub fn create_file(
        &self,
        parent_id: Option<&str>,
        name: &str,
        content: &str,
        mime_type: Option<&str>,
        encoding: &str,
    ) -> Result<Value, String> {
        let unique = self.unique_name(parent_id, name, None);
        let data = if encoding == "data-url" {
            let b64 = content.split(',').last().unwrap_or("");
            use base64::Engine;
            base64::engine::general_purpose::STANDARD
                .decode(b64)
                .unwrap_or_default()
        } else {
            content.as_bytes().to_vec()
        };
        let mime = sniff_mime(&data)
            .or_else(|| mime_type.map(str::to_string))
            .unwrap_or_else(|| infer_mime(&unique).to_string());
        let row = self.insert_node(
            parent_id,
            &unique,
            "file",
            &mime,
            data.len() as i64,
            None,
        )?;
        self.write_storage(&row.id, &data)?;
        Ok(self.row_to_value(&row))
    }

    pub fn rename(&self, id: &str, new_name: &str) -> Result<Value, String> {
        let row = self.get_row(id).ok_or_else(|| "节点不存在".to_string())?;
        let unique = self.unique_name(row.parent_id.as_deref(), new_name, Some(id));
        let mime = if row.kind == "file" {
            infer_mime(&unique).to_string()
        } else {
            row.mime_type.clone()
        };
        self.conn
            .execute(
                "UPDATE nodes SET name = ?1, mime_type = ?2, updated_at = ?3 WHERE id = ?4",
                params![unique, mime, now(), id],
            )
            .map_err(|e| e.to_string())?;
        self.get_node(id).ok_or_else(|| "节点不存在".into())
    }

    pub fn duplicate(&self, ids: &[String]) -> Vec<Value> {
        let mut created = Vec::new();
        for id in ids {
            if let Some(source) = self.get_row(id) {
                let dot = source.name.rfind('.');
                let copy_name = if source.kind == "file" {
                    if let Some(i) = dot {
                        format!("{} 副本{}", &source.name[..i], &source.name[i..])
                    } else {
                        format!("{} 副本", source.name)
                    }
                } else {
                    format!("{} 副本", source.name)
                };
                if let Some(node) = self.clone_subtree(id, source.parent_id.as_deref(), Some(&copy_name)) {
                    let unique = self.unique_name(
                        source.parent_id.as_deref(),
                        &copy_name,
                        Some(&node.id),
                    );
                    self.conn
                        .execute(
                            "UPDATE nodes SET name = ?1 WHERE id = ?2",
                            params![unique, node.id],
                        )
                        .ok();
                    created.push(self.get_node(&node.id).unwrap_or(Value::Null));
                }
            }
        }
        created
    }

    pub fn move_nodes(&self, ids: &[String], target: Option<&str>) -> Vec<Value> {
        let mut moved = Vec::new();
        for id in ids {
            let row = match self.get_row(id) {
                Some(r) => r,
                None => continue,
            };
            if row.kind == "folder" {
                if let Some(target_id) = target {
                    if self.descendant_ids(&[row.id.clone()]).contains(&target_id.to_string()) {
                        continue;
                    }
                }
            }
            let unique = self.unique_name(target, &row.name, Some(id));
            self.conn
                .execute(
                    "UPDATE nodes SET parent_id = ?1, name = ?2, updated_at = ?3 WHERE id = ?4",
                    params![target, unique, now(), id],
                )
                .ok();
            if let Some(node) = self.get_node(id) {
                moved.push(node);
            }
        }
        moved
    }

    pub fn copy_nodes(&self, ids: &[String], target: Option<&str>) -> Vec<Value> {
        let mut created = Vec::new();
        for id in ids {
            if let Some(node) = self.clone_subtree(id, target, None) {
                created.push(self.row_to_value(&node));
            }
        }
        created
    }

    pub fn trash(&self, ids: &[String]) {
        let all = self.descendant_ids(ids);
        let stamp = now();
        for id in all {
            if let Some(row) = self.get_row(&id) {
                let original = if ids.contains(&id) {
                    row.parent_id.clone()
                } else {
                    row.original_parent_id.clone().or(row.parent_id.clone())
                };
                self.conn
                    .execute(
                        "UPDATE nodes SET is_trashed = 1, trashed_at = ?1, original_parent_id = ?2, updated_at = ?3 WHERE id = ?4",
                        params![stamp, original, stamp, id],
                    )
                    .ok();
            }
        }
    }

    pub fn restore(&self, ids: &[String]) {
        let all = self.descendant_ids(ids);
        for id in all.clone() {
            if let Some(row) = self.get_row(&id) {
                let candidate = row.original_parent_id.clone().or_else(|| row.parent_id.clone());
                let target = candidate.filter(|p| {
                    p.is_empty() || (!all.contains(p) && self.get_row(p).map(|r| r.is_trashed == 0).unwrap_or(false))
                });
                self.conn
                    .execute(
                        "UPDATE nodes SET is_trashed = 0, trashed_at = NULL, parent_id = ?1, updated_at = ?2 WHERE id = ?3",
                        params![target, now(), id],
                    )
                    .ok();
            }
        }
    }

    pub fn delete(&self, ids: &[String]) {
        let all = self.descendant_ids(ids);
        for id in all {
            if let Some(row) = self.get_row(&id) {
                if row.kind == "file" {
                    let _ = fs::remove_file(self.storage_path(&id));
                }
                self.conn.execute("DELETE FROM nodes WHERE id = ?1", params![id]).ok();
            }
        }
    }

    pub fn empty_trash(&self) {
        let ids: Vec<String> = self
            .all_rows()
            .into_iter()
            .filter(|r| r.is_trashed != 0)
            .map(|r| r.id)
            .collect();
        self.delete(&ids);
    }

    pub fn favorite(&self, ids: &[String], starred: bool) -> Vec<Value> {
        let flag = if starred { 1 } else { 0 };
        for id in ids {
            self.conn
                .execute("UPDATE nodes SET is_starred = ?1 WHERE id = ?2", params![flag, id])
                .ok();
        }
        ids.iter().filter_map(|id| self.get_node(id)).collect()
    }

    pub fn notes(&self, id: &str, notes: &str) -> Result<Value, String> {
        self.conn
            .execute("UPDATE nodes SET notes = ?1, updated_at = ?2 WHERE id = ?3", params![notes, now(), id])
            .map_err(|e| e.to_string())?;
        self.get_node(id).ok_or_else(|| "文件不存在".into())
    }

    pub fn quota(&self) -> Value {
        let rows = self.all_rows();
        let active: Vec<&NodeRow> = rows.iter().filter(|r| r.is_trashed == 0).collect();
        let trashed: Vec<&NodeRow> = rows.iter().filter(|r| r.is_trashed != 0).collect();
        let used: i64 = active.iter().map(|r| r.size).sum();
        let trash_bytes: i64 = trashed.iter().map(|r| r.size).sum();
        let total = disk_total(&self.data_dir).unwrap_or(FALLBACK_QUOTA);
        json!({
            "usedBytes": used + trash_bytes,
            "totalBytes": total,
            "fileCount": active.iter().filter(|r| r.kind == "file").count(),
            "folderCount": active.iter().filter(|r| r.kind == "folder").count(),
            "trashBytes": trash_bytes
        })
    }

    pub fn get_setting(&self, key: &str) -> Option<String> {
        self.conn
            .query_row(
                "SELECT value FROM settings WHERE key = ?1",
                params![key],
                |r| r.get::<_, String>(0),
            )
            .optional()
            .ok()
            .flatten()
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO settings (key,value) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn reset(&self) -> Result<(), String> {
        let storage = self.data_dir.join("storage").join(LOCAL_USER);
        if storage.exists() {
            fs::remove_dir_all(&storage).map_err(|e| e.to_string())?;
        }
        self.conn
            .execute("DELETE FROM nodes WHERE user_id = ?1", params![LOCAL_USER])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn share_token(&self, id: &str) -> Result<Value, String> {
        let row = self.get_row(id).ok_or_else(|| "文件不存在".to_string())?;
        if row.kind != "file" {
            return Err("文件不存在".into());
        }
        let token = format!("{}-{}", uuid::Uuid::new_v4(), uuid::Uuid::new_v4());
        self.conn
            .execute(
                "INSERT INTO settings (key,value) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![format!("share:{}", token), row.id],
            )
            .map_err(|e| e.to_string())?;
        Ok(json!({ "token": token, "expiresIn": 7 * 24 * 60 * 60 }))
    }

    pub fn resolve_share(&self, token: &str) -> Option<(String, NodeRow)> {
        let id: String = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = ?1",
                params![format!("share:{}", token)],
                |r| r.get::<_, String>(0),
            )
            .optional()
            .ok()
            .flatten()?;
        self.get_row(&id)
            .filter(|r| r.kind == "file" && r.is_trashed == 0)
            .map(|r| (r.id.clone(), r))
    }

    pub fn storage_path_for_node(&self, id: &str) -> Option<PathBuf> {
        self.get_row(id).map(|_| self.storage_path(id))
    }

    pub fn upload_from_path(
        &self,
        path: &Path,
        parent_id: Option<&str>,
        name: &str,
    ) -> Result<Value, String> {
        let metadata = fs::metadata(path).map_err(|e| format!("读取文件失败: {}", e))?;
        let mime = sniff_file_head(path)
            .unwrap_or_else(|| infer_mime(name).to_string());
        let unique = self.unique_name(parent_id, name, None);
        let row = self.insert_node(
            parent_id,
            &unique,
            "file",
            &mime,
            metadata.len() as i64,
            None,
        )?;
        fs::copy(path, self.storage_path(&row.id)).map_err(|e| e.to_string())?;
        Ok(self.row_to_value(&row))
    }

    pub fn download_data(&self, id: &str) -> Result<(String, Vec<u8>), String> {
        let row = self.get_row(id).ok_or_else(|| "文件不存在".to_string())?;
        Ok((row.name.clone(), self.read_storage(id)))
    }

    pub fn compress(&self, ids: &[String], parent_id: Option<&str>, archive_name: Option<&str>) -> Result<Value, String> {
        let targets: Vec<NodeRow> = ids.iter().filter_map(|id| self.get_row(id)).collect();
        if targets.is_empty() {
            return Err("未选择需要压缩的项目".into());
        }
        let fallback = if targets.len() == 1 {
            format!("{}.zip", targets[0].name)
        } else {
            "归档文件.zip".to_string()
        };
        let desired = archive_name.filter(|s| !s.is_empty()).unwrap_or(&fallback);
        let desired = if desired.to_lowercase().ends_with(".zip") {
            desired.to_string()
        } else {
            format!("{}.zip", desired)
        };
        let unique = self.unique_name(parent_id, &desired, None);
        let node = self.insert_node(parent_id, &unique, "file", "application/zip", 0, None)?;
        let target = self.storage_path(&node.id);

        let file = fs::File::create(&target).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(file));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let mut entries = Vec::new();
        for row in &targets {
            self.collect_zip_entries(row, "", &mut zip, options, &mut entries)?;
        }
        zip.finish().map_err(|e| e.to_string())?;
        let size = fs::metadata(&target).map(|m| m.len()).unwrap_or(0) as i64;
        let entries_json = serde_json::to_string(&entries).unwrap_or_default();
        self.conn
            .execute(
                "UPDATE nodes SET size = ?1, archive_entries = ?2 WHERE id = ?3",
                params![size, entries_json, node.id],
            )
            .map_err(|e| e.to_string())?;
        self.get_node(&node.id).ok_or_else(|| "压缩失败".into())
    }

    fn collect_zip_entries(
        &self,
        row: &NodeRow,
        dir: &str,
        zip: &mut zip::ZipWriter<std::io::BufWriter<fs::File>>,
        options: zip::write::SimpleFileOptions,
        entries: &mut Vec<Value>,
    ) -> Result<(), String> {
        let prefix = if dir.is_empty() { String::new() } else { format!("{}/", dir) };
        if row.kind == "folder" {
            let name = format!("{}{}/", prefix, row.name);
            zip.start_file(&name, options).map_err(|e| e.to_string())?;
            entries.push(json!({ "name": name, "size": 0, "kind": "folder" }));
            for child in self.children_of(Some(&row.id)) {
                self.collect_zip_entries(&child, &format!("{}{}", prefix, row.name), zip, options, entries)?;
            }
            return Ok(());
        }
        let name = format!("{}{}", prefix, row.name);
        let data = self.read_storage(&row.id);
        zip.start_file(&name, options).map_err(|e| e.to_string())?;
        zip.write_all(&data).map_err(|e| e.to_string())?;
        entries.push(json!({ "name": name, "size": data.len(), "kind": "file" }));
        Ok(())
    }

    pub fn extract(&self, id: &str) -> Result<Value, String> {
        let archive = self.get_row(id).ok_or_else(|| "归档文件不存在".to_string())?;
        if archive.kind == "folder" {
            return Err("归档文件不存在".into());
        }
        let source = self.storage_path(id);
        let data = fs::read(&source).map_err(|_| "归档文件内容为空".to_string())?;
        let cursor = std::io::Cursor::new(data);
        let mut zip = zip::ZipArchive::new(cursor).map_err(|_| "不是有效的 ZIP 归档".to_string())?;
        let base = archive.name.strip_suffix(".zip").unwrap_or(&archive.name);
        let base = if base.is_empty() { "解压目录" } else { base };
        let folder_name = self.unique_name(archive.parent_id.as_deref(), base, None);
        let folder = self.insert_node(
            archive.parent_id.as_deref(),
            &folder_name,
            "folder",
            "inode/directory",
            0,
            None,
        )?;

        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
            let raw = entry.name().replace('\\', "/");
            let parts: Vec<&str> = raw
                .split('/')
                .filter(|p| !p.is_empty() && *p != "." && *p != "..")
                .collect();
            if parts.is_empty() {
                continue;
            }
            let is_dir = raw.ends_with('/');
            let mut parent = folder.id.clone();
            for part in &parts[..parts.len() - 1] {
                parent = self.ensure_folder(&parent, part)?;
            }
            let leaf = parts[parts.len() - 1];
            if is_dir {
                self.ensure_folder(&parent, leaf)?;
                continue;
            }
            let mut data = Vec::new();
            entry.read_to_end(&mut data).map_err(|e| e.to_string())?;
            let name = self.unique_name(Some(&parent), leaf, None);
            let node = self.insert_node(
                Some(&parent),
                &name,
                "file",
                infer_mime(leaf),
                data.len() as i64,
                None,
            )?;
            self.write_storage(&node.id, &data)?;
        }
        self.get_node(&folder.id).ok_or_else(|| "解压失败".into())
    }

    fn ensure_folder(&self, parent: &str, name: &str) -> Result<String, String> {
        let existing = self.conn
            .query_row(
                "SELECT id FROM nodes WHERE user_id = ?1 AND parent_id = ?2 AND name = ?3 AND kind = 'folder' AND is_trashed = 0",
                params![LOCAL_USER, parent, name],
                |r| r.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(id) = existing {
            return Ok(id);
        }
        let row = self.insert_node(Some(parent), name, "folder", "inode/directory", 0, None)?;
        Ok(row.id)
    }

    pub fn create_upload_session(
        &self,
        upload_id: &str,
        name: &str,
        size: i64,
        parent_id: Option<&str>,
        mime_type: &str,
    ) -> Result<Value, String> {
        let base = self.tmp_dir().join(format!("upload-{}", upload_id));
        let meta = base.with_extension("json");
        let part = base.with_extension("part");
        let existing: Option<(String, i64)> = fs::read_to_string(&meta)
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .map(|v| {
                (
                    v.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
                    v.get("size").and_then(Value::as_i64).unwrap_or(0),
                )
            });
        if let Some((_, existing_size)) = &existing {
            if *existing_size != size {
                return Err("断点记录与文件不一致，请重新上传".into());
            }
        }
        if existing.is_none() || existing.as_ref().map(|(n, _)| n != name).unwrap_or(false) {
            let meta_json = serde_json::to_vec(&json!({
                "name": name, "size": size, "parentId": parent_id, "mimeType": mime_type
            }))
            .map_err(|e| e.to_string())?;
            fs::write(&meta, meta_json).map_err(|e| e.to_string())?;
            if !part.exists() {
                fs::write(&part, b"").map_err(|e| e.to_string())?;
            }
        }
        let offset = fs::metadata(&part).map(|m| m.len()).unwrap_or(0) as i64;
        Ok(json!({ "uploadId": upload_id, "offset": offset, "size": size }))
    }

    pub fn append_chunk(&self, upload_id: &str, offset: i64, chunk: &[u8]) -> Result<Value, String> {
        let base = self.tmp_dir().join(format!("upload-{}", upload_id));
        let meta = base.with_extension("json");
        let part = base.with_extension("part");
        let meta_value: Value = fs::read_to_string(&meta)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .ok_or_else(|| "上传会话不存在或已过期".to_string())?;
        let size = meta_value.get("size").and_then(Value::as_i64).unwrap_or(0);
        let current = fs::metadata(&part).map(|m| m.len()).unwrap_or(0) as i64;
        if offset != current {
            return Err(format!("偏移不一致，当前已接收 {} 字节", current));
        }
        if current + chunk.len() as i64 > size {
            return Err("分片超出文件总大小".into());
        }
        let mut file = fs::OpenOptions::new().append(true).open(&part).map_err(|e| e.to_string())?;
        file.write_all(chunk).map_err(|e| e.to_string())?;
        Ok(json!({ "uploadId": upload_id, "offset": current + chunk.len() as i64, "size": size }))
    }

    pub fn complete_upload(&self, upload_id: &str) -> Result<Value, String> {
        let base = self.tmp_dir().join(format!("upload-{}", upload_id));
        let meta = base.with_extension("json");
        let part = base.with_extension("part");
        let meta_value: Value = fs::read_to_string(&meta)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .ok_or_else(|| "上传会话不存在或已过期".to_string())?;
        let name = meta_value.get("name").and_then(Value::as_str).unwrap_or("未命名");
        let size = meta_value.get("size").and_then(Value::as_i64).unwrap_or(0);
        let parent_id = meta_value.get("parentId").and_then(Value::as_str).filter(|s| *s != "root");
        let mime = meta_value.get("mimeType").and_then(Value::as_str).unwrap_or("application/octet-stream");
        let current = fs::metadata(&part).map(|m| m.len()).unwrap_or(0) as i64;
        if current != size {
            return Err(format!("文件尚未上传完成 ({}/{})", current, size));
        }
        let data = fs::read(&part).map_err(|e| e.to_string())?;
        let unique = self.unique_name(parent_id, name, None);
        let detected = sniff_mime(&data).unwrap_or_else(|| mime.to_string());
        let node = self.insert_node(parent_id, &unique, "file", &detected, size, None)?;
        self.write_storage(&node.id, &data)?;
        let _ = fs::remove_file(&part);
        let _ = fs::remove_file(&meta);
        Ok(self.row_to_value(&node))
    }

    pub fn cancel_upload(&self, upload_id: &str) {
        let base = self.tmp_dir().join(format!("upload-{}", upload_id));
        let _ = fs::remove_file(base.with_extension("part"));
        let _ = fs::remove_file(base.with_extension("json"));
    }
}

fn row_to_node(row: &rusqlite::Row<'_>) -> Result<NodeRow, rusqlite::Error> {
    Ok(NodeRow {
        id: row.get(0)?,
        parent_id: row.get(1)?,
        name: row.get(2)?,
        kind: row.get(3)?,
        mime_type: row.get(4)?,
        size: row.get(5)?,
        is_starred: row.get(6)?,
        is_trashed: row.get(7)?,
        trashed_at: row.get(8)?,
        original_parent_id: row.get(9)?,
        notes: row.get(10)?,
        archive_entries: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn now_public() -> String {
    now()
}

fn get_extension(name: &str) -> Option<String> {
    let idx = name.rfind('.')?;
    if idx == 0 {
        return None;
    }
    Some(name[idx + 1..].to_lowercase())
}

fn infer_mime(name: &str) -> &'static str {
    match get_extension(name).as_deref().unwrap_or("") {
        "md" | "markdown" => "text/markdown",
        "txt" | "ts" | "tsx" | "js" | "jsx" | "py" | "sql" => "text/plain",
        "json" => "application/json",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "xml" => "application/xml",
        "yaml" | "yml" => "text/yaml",
        "sh" => "text/x-sh",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "zip" => "application/zip",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

fn is_text_mime(mime: &str) -> bool {
    mime.starts_with("text/")
        || matches!(
            mime,
            "application/json"
                | "application/xml"
                | "application/javascript"
                | "text/javascript"
                | "image/svg+xml"
        )
}

fn sniff_file_head(path: &Path) -> Option<String> {
    use std::io::Read;
    let mut file = fs::File::open(path).ok()?;
    let mut buffer = [0u8; 512];
    let read = file.read(&mut buffer).ok()?;
    sniff_mime(&buffer[..read])
}

fn sniff_mime(data: &[u8]) -> Option<String> {
    if data.len() < 4 {
        return None;
    }
    let ascii = |start: usize, end: usize| -> String {
        let end = end.min(data.len());
        String::from_utf8_lossy(&data[start..end]).to_string()
    };
    if data[0] == 0xff && data.get(1) == Some(&0xd8) && data.get(2) == Some(&0xff) {
        return Some("image/jpeg".into());
    }
    if data.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        return Some("image/png".into());
    }
    if ascii(0, 6) == "GIF87a" || ascii(0, 6) == "GIF89a" {
        return Some("image/gif".into());
    }
    if ascii(0, 4) == "RIFF" && ascii(8, 12) == "WEBP" {
        return Some("image/webp".into());
    }
    if ascii(0, 4) == "RIFF" && ascii(8, 12) == "WAVE" {
        return Some("audio/wav".into());
    }
    if data[0] == 0x42 && data.get(1) == Some(&0x4d) {
        return Some("image/bmp".into());
    }
    if ascii(4, 8) == "ftyp" {
        let brand = ascii(8, 12).to_lowercase();
        if brand.starts_with("avi") {
            return Some("image/avif".into());
        }
        if brand.starts_with("hei") || brand == "mif1" || brand == "msf1" {
            return Some("image/heic".into());
        }
        if brand == "qt  " {
            return Some("video/quicktime".into());
        }
        if ["isom", "iso2", "mp41", "mp42", "avc1", "dash"].contains(&brand.as_str()) {
            return Some("video/mp4".into());
        }
    }
    if data.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        return Some("video/webm".into());
    }
    if ascii(0, 5) == "%PDF-" {
        return Some("application/pdf".into());
    }
    if data[0] == 0x50 && matches!(data.get(1), Some(b'K')) && matches!(data.get(2), Some(0x03 | 0x05)) {
        return Some("application/zip".into());
    }
    if ascii(0, 3) == "ID3" || matches!(data[0], 0xff) && matches!(data.get(1), Some(0xfb | 0xf3 | 0xf2)) {
        return Some("audio/mpeg".into());
    }
    if ascii(0, 4) == "OggS" {
        return Some("audio/ogg".into());
    }
    let text = ascii(0, 512).trim_start().to_lowercase();
    if text.starts_with("<svg") || ((text.starts_with("<?xml") || text.starts_with("<!--")) && text.contains("<svg")) {
        return Some("image/svg+xml".into());
    }
    None
}

#[cfg(windows)]
fn disk_total(path: &Path) -> Option<i64> {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut free: u64 = 0;
    let mut total: u64 = 0;
    unsafe {
        if windows_GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, &mut total, std::ptr::null_mut()) != 0 {
            return Some(total as i64);
        }
    }
    None
}

#[cfg(windows)]
extern "system" {
    #[link_name = "GetDiskFreeSpaceExW"]
    fn windows_GetDiskFreeSpaceExW(
        directory: *const u16,
        free_available: *mut u64,
        total_bytes: *mut u64,
        total_free: *mut u64,
    ) -> i32;
}

#[cfg(not(windows))]
fn disk_total(_path: &Path) -> Option<i64> {
    None
}
