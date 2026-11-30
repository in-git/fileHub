use serde::Deserialize;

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
        std::thread::spawn(move || {
            if let Err(error) = start_drag(files) {
                eprintln!("[drag-out] {error}");
            }
        });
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
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![start_file_drag])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
