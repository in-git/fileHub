use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager};

const BACKEND_PORT: u16 = 51837;
const UPLOAD_CHUNK_SIZE: usize = 8 * 1024 * 1024;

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

// ---------- Tauri IPC 直传：前端只传路径，Rust 读文件并分片交给内嵌后端 ----------

#[derive(Deserialize)]
struct UploadSource {
    path: String,
}

#[derive(Deserialize)]
struct UploadOptions {
    parent_id: Option<String>,
    base_url: String,
    access_mode: String,
    auth_token: String,
    sharecode: String,
}

#[derive(Clone, Serialize)]
struct UploadProgressPayload {
    path: String,
    name: String,
    size: u64,
    percent: u32,
}

fn make_upload_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let mut hasher = DefaultHasher::new();
    nanos.hash(&mut hasher);
    format!("n{:x}{:x}", nanos, hasher.finish())
}

fn percent_encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

fn api_url(base: &str, path: &str, sharecode: &str) -> String {
    let mut url = format!("{}{}", base.trim_end_matches('/'), path);
    if !sharecode.trim().is_empty() {
        url.push_str(if url.contains('?') { "&sharecode=" } else { "?sharecode=" });
        url.push_str(&percent_encode(sharecode.trim()));
    }
    url
}

fn mime_from_name(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "heic" | "heif" => "image/heic",
        "pdf" => "application/pdf",
        "zip" => "application/zip",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "txt" | "md" | "markdown" | "json" | "js" | "mjs" | "jsx" | "ts" | "tsx" | "css"
        | "html" | "htm" | "xml" | "yaml" | "yml" | "py" | "sql" | "sh" | "csv" | "log" => {
            "text/plain"
        }
        _ => "application/octet-stream",
    }
}

fn send_json(
    url: &str,
    options: &UploadOptions,
    body: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let mut req = ureq::post(url)
        .header("Content-Type", "application/json")
        .header("X-Access-Mode", &options.access_mode);
    if !options.auth_token.trim().is_empty() {
        req = req.header("X-Auth-Token", options.auth_token.trim());
    }
    let resp = req.send_json(body).map_err(|e| e.to_string())?;
    let mut body = resp.into_body();
    body.read_json::<serde_json::Value>()
        .map_err(|e| e.to_string())
}

/// 桌面端上传：Rust 直接从本地路径读文件，分片 POST 到内嵌后端的断点续传接口。
/// 文件内容不进入渲染进程，也不经过 multipart 序列化。
#[tauri::command]
fn upload_native_files(
    app: tauri::AppHandle,
    sources: Vec<UploadSource>,
    options: UploadOptions,
) -> Result<Vec<serde_json::Value>, String> {
    let mut created = Vec::new();

    for source in sources {
        let path = PathBuf::from(&source.path);
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .ok_or_else(|| format!("无法读取文件名: {}", source.path))?;
        let size = std::fs::metadata(&path)
            .map_err(|e| format!("无法读取文件 {}: {}", name, e))?
            .len();
        let upload_id = make_upload_id();

        let init = send_json(
            &api_url(&options.base_url, "/api/v1/uploads/init", &options.sharecode),
            &options,
            serde_json::json!({
                "uploadId": upload_id,
                "name": name,
                "size": size,
                "parentId": options.parent_id,
                "mimeType": mime_from_name(&name),
            }),
        )?;
        let mut offset = init.get("offset").and_then(|v| v.as_u64()).unwrap_or(0);

        let mut file = std::fs::File::open(&path)
            .map_err(|e| format!("无法打开文件 {}: {}", name, e))?;
        file.seek(std::io::SeekFrom::Start(offset))
            .map_err(|e| format!("定位文件失败: {}", e))?;
        let mut buffer = vec![0u8; UPLOAD_CHUNK_SIZE];

        loop {
            let read = file
                .read(&mut buffer)
                .map_err(|e| format!("读取文件失败: {}", e))?;
            if read == 0 {
                break;
            }
            let chunk_url = api_url(
                &options.base_url,
                &format!("/api/v1/uploads/{}/chunk?offset={}", upload_id, offset),
                &options.sharecode,
            );
            let mut req = ureq::put(&chunk_url)
                .header("Content-Type", "application/octet-stream")
                .header("X-Access-Mode", &options.access_mode);
            if !options.auth_token.trim().is_empty() {
                req = req.header("X-Auth-Token", options.auth_token.trim());
            }
            let resp = req.send(&buffer[..read]).map_err(|e| e.to_string())?;
            let mut body = resp.into_body();
            let ack: serde_json::Value = body
                .read_json::<serde_json::Value>()
                .map_err(|e| e.to_string())?;
            offset = ack
                .get("offset")
                .and_then(|v| v.as_u64())
                .unwrap_or_else(|| offset + read as u64);
            let percent = if size == 0 {
                100
            } else {
                ((offset * 100) / size) as u32
            };
            let _ = app.emit(
                "filehub-upload-progress",
                UploadProgressPayload {
                    path: source.path.clone(),
                    name: name.clone(),
                    size,
                    percent,
                },
            );
        }

        let node = send_json(
            &api_url(
                &options.base_url,
                &format!("/api/v1/uploads/{}/complete", upload_id),
                &options.sharecode,
            ),
            &options,
            serde_json::json!({}),
        )?;
        created.push(node);
    }

    Ok(created)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let child = spawn_backend(app.handle())?;
            app.manage(BackendProcess(Mutex::new(child)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![start_file_drag, upload_native_files])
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
