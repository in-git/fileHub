use crate::store::Store;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Emitter, State};

pub struct AppState {
    pub store: Arc<std::sync::Mutex<Store>>,
}

fn with_store<T, F>(state: &State<'_, AppState>, f: F) -> Result<T, String>
where
    F: FnOnce(&Store) -> Result<T, String>,
{
    let guard = state.store.lock().map_err(|e| e.to_string())?;
    f(&guard)
}

#[tauri::command]
pub fn fs_list_directory(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    special: Option<String>,
    search: Option<String>,
    sort_by: Option<String>,
    sort_order: Option<String>,
) -> Result<Vec<Value>, String> {
    with_store(&state, |s| {
        Ok(s.list_directory(
            parent_id.as_deref().filter(|v| *v != "root" && !v.is_empty()),
            special.as_deref(),
            search.as_deref(),
            sort_by.as_deref(),
            sort_order.as_deref(),
        ))
    })
}

#[tauri::command]
pub fn fs_get_node(state: State<'_, AppState>, id: String) -> Result<Option<Value>, String> {
    with_store(&state, |s| Ok(s.get_node(&id)))
}

#[tauri::command]
pub fn fs_get_path(state: State<'_, AppState>, id: String) -> Result<Vec<Value>, String> {
    with_store(&state, |s| Ok(s.get_path(&id)))
}

#[tauri::command]
pub fn fs_get_tree(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    with_store(&state, |s| Ok(s.get_tree()))
}

#[tauri::command]
pub fn fs_get_content(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    with_store(&state, |s| s.get_content(&id))
}

#[tauri::command]
pub fn fs_save_content(
    state: State<'_, AppState>,
    id: String,
    content: String,
    encoding: Option<String>,
) -> Result<Value, String> {
    with_store(&state, |s| s.save_content(&id, &content, encoding.as_deref().unwrap_or("utf-8")))
}

#[tauri::command]
pub fn fs_create_folder(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    name: String,
) -> Result<Value, String> {
    with_store(&state, |s| {
        s.create_folder(parent_id.as_deref().filter(|v| *v != "root" && !v.is_empty()), &name)
    })
}

#[tauri::command]
pub fn fs_create_file(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    name: String,
    content: Option<String>,
    mime_type: Option<String>,
    encoding: Option<String>,
) -> Result<Value, String> {
    with_store(&state, |s| {
        s.create_file(
            parent_id.as_deref().filter(|v| *v != "root" && !v.is_empty()),
            &name,
            content.as_deref().unwrap_or(""),
            mime_type.as_deref(),
            encoding.as_deref().unwrap_or("utf-8"),
        )
    })
}

#[tauri::command]
pub fn fs_rename(state: State<'_, AppState>, id: String, name: String) -> Result<Value, String> {
    with_store(&state, |s| s.rename(&id, &name))
}

#[tauri::command]
pub fn fs_duplicate(state: State<'_, AppState>, ids: Vec<String>) -> Result<Vec<Value>, String> {
    with_store(&state, |s| Ok(s.duplicate(&ids)))
}

#[tauri::command]
pub fn fs_move(
    state: State<'_, AppState>,
    ids: Vec<String>,
    target_parent_id: Option<String>,
) -> Result<Vec<Value>, String> {
    with_store(&state, |s| {
        Ok(s.move_nodes(&ids, target_parent_id.as_deref().filter(|v| *v != "root" && !v.is_empty())))
    })
}

#[tauri::command]
pub fn fs_copy(
    state: State<'_, AppState>,
    ids: Vec<String>,
    target_parent_id: Option<String>,
) -> Result<Vec<Value>, String> {
    with_store(&state, |s| {
        Ok(s.copy_nodes(&ids, target_parent_id.as_deref().filter(|v| *v != "root" && !v.is_empty())))
    })
}

#[tauri::command]
pub fn fs_trash(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    with_store(&state, |s| {
        s.trash(&ids);
        Ok(())
    })
}

#[tauri::command]
pub fn fs_restore(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    with_store(&state, |s| {
        s.restore(&ids);
        Ok(())
    })
}

#[tauri::command]
pub fn fs_delete(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    with_store(&state, |s| {
        s.delete(&ids);
        Ok(())
    })
}

#[tauri::command]
pub fn fs_empty_trash(state: State<'_, AppState>) -> Result<(), String> {
    with_store(&state, |s| {
        s.empty_trash();
        Ok(())
    })
}

#[tauri::command]
pub fn fs_favorite(
    state: State<'_, AppState>,
    ids: Vec<String>,
    starred: bool,
) -> Result<Vec<Value>, String> {
    with_store(&state, |s| Ok(s.favorite(&ids, starred)))
}

#[tauri::command]
pub fn fs_notes(state: State<'_, AppState>, id: String, notes: String) -> Result<Value, String> {
    with_store(&state, |s| s.notes(&id, &notes))
}

#[tauri::command]
pub fn fs_search(state: State<'_, AppState>, query: String) -> Result<Vec<Value>, String> {
    with_store(&state, |s| Ok(s.list_directory(None, None, Some(&query), None, None)))
}

#[tauri::command]
pub fn fs_quota(state: State<'_, AppState>) -> Result<Value, String> {
    with_store(&state, |s| Ok(s.quota()))
}

#[tauri::command]
pub fn fs_reset(state: State<'_, AppState>) -> Result<(), String> {
    with_store(&state, |s| s.reset())
}

#[tauri::command]
pub fn fs_share_token(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    with_store(&state, |s| s.share_token(&id))
}

#[tauri::command]
pub fn fs_lan_address() -> Option<String> {
    use std::net::UdpSocket;
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    socket.local_addr().ok().map(|a| a.ip().to_string())
}

#[tauri::command]
pub fn fs_compress(
    state: State<'_, AppState>,
    ids: Vec<String>,
    parent_id: Option<String>,
    archive_name: Option<String>,
) -> Result<Value, String> {
    with_store(&state, |s| {
        s.compress(
            &ids,
            parent_id.as_deref().filter(|v| *v != "root" && !v.is_empty()),
            archive_name.as_deref(),
        )
    })
}

#[tauri::command]
pub fn fs_extract(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    with_store(&state, |s| s.extract(&id))
}

#[tauri::command]
pub fn fs_storage_path(state: State<'_, AppState>, id: String) -> Result<Option<String>, String> {
    with_store(&state, |s| {
        Ok(s.storage_path_for_node(&id).map(|p| p.to_string_lossy().to_string()))
    })
}

#[tauri::command]
pub fn fs_download(
    state: State<'_, AppState>,
    id: String,
    target_path: String,
) -> Result<(), String> {
    let (name, data) = with_store(&state, |s| s.download_data(&id))?;
    let target = PathBuf::from(&target_path);
    let final_target = if target.is_dir() { target.join(&name) } else { target };
    if let Some(parent) = final_target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&final_target, &data).map_err(|e| e.to_string())
}

/// 上传本地文件：流式复制进仓库，无需经 HTTP / multipart 中转。
#[tauri::command]
pub fn upload_native_files(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
    parent_id: Option<String>,
) -> Result<Vec<Value>, String> {
    let target_parent = parent_id.as_deref().filter(|v| *v != "root" && !v.is_empty());
    let mut created = Vec::new();
    for path in &paths {
        let source = PathBuf::from(path);
        let name = source
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .ok_or_else(|| format!("无法读取文件名: {}", path))?;
        let node = with_store(&state, |s| s.upload_from_path(&source, target_parent, &name))?;
        let _ = app.emit(
            "filehub-upload-progress",
            serde_json::json!({
                "path": path,
                "name": name,
                "size": node.get("size").and_then(Value::as_i64).unwrap_or(0),
                "percent": 100,
            }),
        );
        created.push(node);
    }
    Ok(created)
}
