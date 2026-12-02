use serde::Deserialize;
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;

const BACKEND_PORT: u16 = 51837;

struct BackendProcess(Mutex<Option<Child>>);

fn log_backend(data_dir: &PathBuf, message: &str) {
    use std::io::Write;
    let line = format!("{message}\n");
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(data_dir.join("backend-launch.log"))
    {
        let _ = file.write_all(line.as_bytes());
    }
}

/// 去掉 Windows 扩展路径前缀，避免把 \\?\E:\... 传给 Node 时被错误解析。
fn plain_path(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy().to_string();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

fn backend_port_open() -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], BACKEND_PORT));
    TcpStream::connect_timeout(&addr, Duration::from_millis(200)).is_ok()
}

fn spawn_backend(app: &tauri::AppHandle) -> std::io::Result<Option<Child>> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| std::io::Error::other(error.to_string()))?
        .join("filehub-data");
    std::fs::create_dir_all(&data_dir)?;

    if backend_port_open() {
        log_backend(&data_dir, "port already open; skip embedded backend");
        return Ok(None);
    }

    let (node, entry) = if cfg!(debug_assertions) {
        (
            PathBuf::from("node"),
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../backend/dist/index.js"),
        )
    } else {
        let resources = app
            .path()
            .resource_dir()
            .map_err(|error| std::io::Error::other(error.to_string()))?;
        (
            plain_path(resources.join("resources/runtime/node.exe")),
            plain_path(resources.join("resources/backend/dist/index.js")),
        )
    };

    log_backend(&data_dir, &format!("spawning node={:?} entry={:?}", node, entry));
    let log_path = data_dir.join("backend-stderr.log");
    let stderr_file = std::fs::File::create(&log_path)?;
    let working_dir = entry
        .parent()
        .and_then(|dir| dir.parent())
        .map(|dir| dir.to_path_buf());

    let mut command = Command::new(&node);
    command
        .arg(&entry)
        .env("PORT", BACKEND_PORT.to_string())
        .env("DATA_DIR", &data_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(std::fs::File::create(data_dir.join("backend-stdout.log"))?))
        .stderr(Stdio::from(stderr_file));
    if let Some(dir) = working_dir {
        command.current_dir(dir);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    let child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            log_backend(&data_dir, &format!("spawn failed: {error}"));
            return Err(error);
        }
    };
    log_backend(&data_dir, &format!("spawned pid={}", child.id()));
    for _ in 0..100 {
        if backend_port_open() {
            log_backend(&data_dir, "backend port ready");
            return Ok(Some(child));
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    let stderr = std::fs::read_to_string(&log_path).unwrap_or_default();
    log_backend(&data_dir, &format!("backend timeout; stderr={}", stderr.trim()));
    Ok(Some(child))
}

#[derive(Deserialize)]
struct DragFile {
    url: String,
    name: String,
    size: Option<u64>,
}

/// 从网盘服务器按需读取文件内容，供 Windows 拖出使用，不在本地落盘。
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
                Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
                _ => (base_name.as_str(), String::new()),
            };
            name = format!("{stem} ({index}){extension}");
            index += 1;
        }

        let source = RemoteFileSource { url: file.url };
        let mut virtual_file =
            virtual_file_transfer::VirtualFile::new(&name, Box::new(source))
                .map_err(|error| error.to_string())?;
        if let Some(size) = file.size {
            virtual_file = virtual_file.with_size(size);
        }
        virtual_files.push(virtual_file);
    }

    let handle = virtual_file_transfer::begin_drag(virtual_files).map_err(|error| error.to_string())?;
    // 接收方（资源管理器）可能异步读取内容，保持句柄存活一段时间再释放。
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(30 * 60));
        drop(handle);
    });
    Ok(())
}

/// 前端触发原生拖出：把网盘文件拖到 Windows 资源管理器/桌面等位置。
#[tauri::command]
fn start_file_drag(files: Vec<DragFile>) -> Result<(), String> {
    if files.is_empty() {
        return Ok(());
    }

    #[cfg(windows)]
    {
        // Windows 原生拖放必须在主线程、当前拖拽手势内启动，
        // 放到后台线程会导致资源管理器收不到拖拽数据。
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let child = spawn_backend(app.handle())?;
            app.manage(BackendProcess(Mutex::new(child)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![start_file_drag])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app: &tauri::AppHandle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            if let Some(state) = app.try_state::<BackendProcess>() {
                if let Ok(mut guard) = state.0.lock() {
                    if let Some(child) = guard.as_mut() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
        }
    });
}
