mod commands;
mod http_server;
mod store;

use commands::AppState;
use serde::Deserialize;
use std::net::{SocketAddr, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use store::Store;
use tauri::Manager;

const BACKEND_PORT: u16 = 51837;

fn backend_port_open() -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], BACKEND_PORT));
    TcpStream::connect_timeout(&addr, Duration::from_millis(200)).is_ok()
}

#[derive(Deserialize)]
struct DragFile {
    url: String,
    name: String,
    size: Option<u64>,
}

#[cfg(windows)]
struct RemoteFileSource {
    url: String,
}

#[cfg(windows)]
impl virtual_file_transfer::FileSource for RemoteFileSource {
    fn open(&self) -> std::io::Result<virtual_file_transfer::SourceReader> {
        let response = ureq::get(&self.url)
            .call()
            .map_err(|error| std::io::Error::other(error.to_string()))?;
        let reader = response.into_body().into_reader();
        Ok(virtual_file_transfer::SourceReader::streaming(reader))
    }
}

#[cfg(windows)]
fn sanitize_file_name(name: &str) -> String {
    let mut cleaned: String = name
        .chars()
        .map(|ch| {
            if matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
                || (ch as u32) < 0x20
            {
                '_'
            } else {
                ch
            }
        })
        .collect();
    while cleaned.ends_with(' ') || cleaned.ends_with('.') {
        cleaned.pop();
    }
    if cleaned.is_empty() {
        cleaned = "未命名文件".to_string();
    }
    cleaned
}

#[cfg(windows)]
fn start_drag(files: Vec<DragFile>) -> Result<(), String> {
    use std::collections::HashSet;
    let mut used_names: HashSet<String> = HashSet::new();
    let mut virtual_files = Vec::with_capacity(files.len());

    for file in files {
        let base_name = sanitize_file_name(&file.name);
        let mut name = base_name.clone();
        let mut index = 2;
        while !used_names.insert(name.clone()) {
            let (stem, extension) = match base_name.rsplit_once('.') {
                Some((stem, extension)) if !stem.is_empty() => {
                    (stem, format!(".{extension}"))
                }
                _ => (base_name.as_str(), String::new()),
            };
            name = format!("{stem} ({index}){extension}");
            index += 1;
        }

        let source = RemoteFileSource { url: file.url };
        let mut virtual_file = virtual_file_transfer::VirtualFile::new(&name, Box::new(source))
            .map_err(|error| error.to_string())?;
        if let Some(size) = file.size {
            virtual_file = virtual_file.with_size(size);
        }
        virtual_files.push(virtual_file);
    }

    let handle = virtual_file_transfer::begin_drag(virtual_files).map_err(|error| error.to_string())?;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(30 * 60));
        drop(handle);
    });
    Ok(())
}

#[tauri::command]
fn start_file_drag(files: Vec<DragFile>) -> Result<(), String> {
    if files.is_empty() {
        return Ok(());
    }
    #[cfg(windows)]
    {
        if let Err(error) = start_drag(files) {
            eprintln!("[drag-out] {error}");
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = files;
        Err("当前平台暂不支持拖出到系统文件管理器".into())
    }
}

#[tauri::command]
fn open_storage_folder(app: tauri::AppHandle) -> Result<(), String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("filehub-data")
        .join("storage");
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = std::process::Command::new("explorer");
        cmd.arg(&data_dir).creation_flags(0x08000000).spawn().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(&data_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| std::io::Error::other(e.to_string()))?
                .join("filehub-data");
            let store = Store::open(data_dir.clone())?;
            let shared = Arc::new(Mutex::new(store));

            if !backend_port_open() {
                http_server::start_http_server(shared.clone(), BACKEND_PORT, data_dir);
            }

            app.manage(AppState { store: shared });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_file_drag,
            open_storage_folder,
            commands::fs_list_directory,
            commands::fs_get_node,
            commands::fs_get_path,
            commands::fs_get_tree,
            commands::fs_get_content,
            commands::fs_save_content,
            commands::fs_create_folder,
            commands::fs_create_file,
            commands::fs_rename,
            commands::fs_duplicate,
            commands::fs_move,
            commands::fs_copy,
            commands::fs_trash,
            commands::fs_restore,
            commands::fs_delete,
            commands::fs_empty_trash,
            commands::fs_favorite,
            commands::fs_notes,
            commands::fs_search,
            commands::fs_quota,
            commands::fs_reset,
            commands::fs_share_token,
            commands::fs_lan_address,
            commands::fs_compress,
            commands::fs_extract,
            commands::fs_storage_path,
            commands::fs_download,
            commands::upload_native_files,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app, _event| {});
}
