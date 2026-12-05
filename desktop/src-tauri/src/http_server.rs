use crate::store::Store;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

pub fn start_http_server(store: Arc<Mutex<Store>>, port: u16, _data_dir: PathBuf) {
    std::thread::spawn(move || {
        let addr = format!("0.0.0.0:{}", port);
        let listener = match TcpListener::bind(&addr) {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[http] failed to bind {}: {}", addr, e);
                return;
            }
        };
        for stream in listener.incoming() {
            match stream {
                Ok(stream) => {
                    let store = store.clone();
                    std::thread::spawn(move || {
                        if let Err(e) = handle_client(stream, store) {
                            eprintln!("[http] client error: {}", e);
                        }
                    });
                }
                Err(e) => eprintln!("[http] accept error: {}", e),
            }
        }
    });
}

struct Request {
    method: String,
    path: String,
    query: std::collections::HashMap<String, String>,
    headers: std::collections::HashMap<String, String>,
    body: Vec<u8>,
}

fn handle_client(mut stream: TcpStream, store: Arc<Mutex<Store>>) -> std::io::Result<()> {
    let mut reader = BufReader::new(&stream);
    let mut request_line = String::new();
    reader.read_line(&mut request_line)?;
    let mut parts = request_line.trim().split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let raw_target = parts.next().unwrap_or("/").to_string();

    let mut headers = std::collections::HashMap::new();
    loop {
        let mut line = String::new();
        reader.read_line(&mut line)?;
        if line == "\r\n" || line == "\n" || line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_lowercase(), v.trim().to_string());
        }
    }

    let content_length: usize = headers
        .get("content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        reader.read_exact(&mut body)?;
    }
    drop(reader);

    let (path_only, query_string) = raw_target
        .split_once('?')
        .unwrap_or((raw_target.as_str(), ""));
    let query = parse_query(query_string);
    let request = Request {
        method,
        path: path_only.to_string(),
        query,
        headers,
        body,
    };

    let (status, content_type, response_body) = route(&request, &store);
    write_response(&mut stream, status, &content_type, &response_body)?;
    Ok(())
}

fn parse_query(query: &str) -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(percent_decode(k), percent_decode(v));
        }
    }
    map
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &s[i + 1..i + 3];
            if let Ok(v) = u8::from_str_radix(hex, 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn route(req: &Request, store: &Arc<Mutex<Store>>) -> (u16, String, Vec<u8>) {
    let path = req.path.as_str();
    if req.method == "OPTIONS" {
        return (204, "text/plain".to_string(), Vec::new());
    }
    if path == "/api/health" {
        return json_response(200, &json!({ "data": { "status": "ok", "service": "filehub-rust" } }));
    }
    if path == "/api/lan-address" {
        let address = lan_address();
        return json_response(200, &json!({ "data": { "address": address } }));
    }
    if let Some(token) = path.strip_prefix("/api/share/") {
        return handle_share(store, token);
    }
    // 插件初始化会调握手接口；桌面端为单用户本地模式，返回最小的本地用户桩即可。
    if path == "/api/v1/auth/handshake" {
        return json_response(200, &json!({ "data": {
            "publicKey": "0474b1d5f8a2c3e6b9f0d1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7",
            "nonce": "local-mode-nonce",
            "keyId": "local0000000",
            "expiresIn": 300
        }}));
    }
    if path == "/api/v1/auth/me" {
        return json_response(200, &json!({ "data": { "user": {
            "id": "local_user", "username": "local_user",
            "displayName": "本地用户", "createdAt": "2026-01-01T00:00:00.000Z"
        }}}));
    }
    if path.starts_with("/api/v1/auth/") {
        return json_response(200, &json!({ "data": { "success": true, "token": "local-mode" }}));
    }
    if !path.starts_with("/api/v1/") {
        return text_response(404, "Not Found");
    }
    handle_api_v1(req, store)
}

fn json_body(req: &Request) -> Value {
    serde_json::from_slice(&req.body).unwrap_or(json!({}))
}

fn str_ids(value: &Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(Value::as_str).map(str::to_string).collect())
        .unwrap_or_default()
}

fn parent_of<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty() && *s != "root")
}

fn handle_api_v1(req: &Request, store: &Arc<Mutex<Store>>) -> (u16, String, Vec<u8>) {
    let path = req.path.strip_prefix("/api/v1").unwrap_or("");
    let method = req.method.as_str();
    let guard = match store.lock() {
        Ok(g) => g,
        Err(_) => return text_response(500, "store lock error"),
    };
    let q = &req.query;

    match (method, path) {
        // ---------- 目录 / 列表 ----------
        ("GET", "/files") => {
            let parent = q.get("parentId").map(String::as_str).filter(|s| *s != "root" && !s.is_empty());
            let special = q.get("special").map(String::as_str);
            let search = q.get("search").map(String::as_str);
            let sort_by = q.get("sortBy").map(String::as_str);
            let sort_order = q.get("sortOrder").map(String::as_str);
            json_response(200, &json!({ "data": guard.list_directory(parent, special, search, sort_by, sort_order) }))
        }
        ("GET", "/files/tree") => json_response(200, &json!({ "data": guard.get_tree() })),
        ("GET", "/storage/quota") => json_response(200, &json!({ "data": guard.quota() })),

        // ---------- 创建 ----------
        ("POST", "/folders") => {
            let body = json_body(req);
            let parent = parent_of(&body, "parentId");
            let name = body.get("name").and_then(Value::as_str).unwrap_or("未命名文件夹");
            match guard.create_folder(parent, name) {
                Ok(node) => json_response(201, &json!({ "data": node })),
                Err(e) => text_response(500, &e),
            }
        }
        ("POST", "/files") => {
            let body = json_body(req);
            let parent = parent_of(&body, "parentId");
            let name = body.get("name").and_then(Value::as_str).unwrap_or("未命名文稿.txt");
            let content = body.get("content").and_then(Value::as_str).unwrap_or("");
            let mime = body.get("mimeType").and_then(Value::as_str);
            let encoding = body.get("encoding").and_then(Value::as_str).unwrap_or("utf-8");
            match guard.create_file(parent, name, content, mime, encoding) {
                Ok(node) => json_response(201, &json!({ "data": node })),
                Err(e) => text_response(500, &e),
            }
        }
        ("POST", "/files/upload") => handle_multipart_upload(req, &guard),

        // ---------- 分片上传（断点续传，插件对接用） ----------
        ("POST", "/uploads/init") => {
            let body = json_body(req);
            let upload_id = body.get("uploadId").and_then(Value::as_str).unwrap_or("");
            let name = body.get("name").and_then(Value::as_str).unwrap_or("").trim();
            let size = body.get("size").and_then(Value::as_i64).unwrap_or(-1);
            if upload_id.is_empty() || name.is_empty() || size < 0 {
                return text_response(400, "上传参数无效");
            }
            let parent = parent_of(&body, "parentId");
            let mime = body.get("mimeType").and_then(Value::as_str).unwrap_or("application/octet-stream");
            match guard.create_upload_session(upload_id, name, size, parent, mime) {
                Ok(v) => json_response(200, &json!({ "data": v })),
                Err(e) => text_response(400, &e),
            }
        }
        ("PUT", p) if p.starts_with("/uploads/") && p.ends_with("/chunk") => {
            let upload_id = p.trim_start_matches("/uploads/").trim_end_matches("/chunk");
            let offset: i64 = q.get("offset").and_then(|v| v.parse().ok()).unwrap_or(-1);
            if req.body.is_empty() {
                return text_response(400, "分片内容为空");
            }
            match guard.append_chunk(upload_id, offset, &req.body) {
                Ok(v) => json_response(200, &json!({ "data": v })),
                Err(e) => text_response(409, &e),
            }
        }
        ("POST", p) if p.starts_with("/uploads/") && p.ends_with("/complete") => {
            let upload_id = p.trim_start_matches("/uploads/").trim_end_matches("/complete");
            match guard.complete_upload(upload_id) {
                Ok(v) => json_response(201, &json!({ "data": v })),
                Err(e) => text_response(409, &e),
            }
        }
        ("DELETE", p) if p.starts_with("/uploads/") => {
            let upload_id = p.trim_start_matches("/uploads/");
            guard.cancel_upload(upload_id);
            json_response(200, &json!({ "data": { "canceled": true } }))
        }

        // ---------- 批量操作 ----------
        ("POST", "/files/duplicate") => {
            let ids = str_ids(&json_body(req), "nodeIds");
            json_response(200, &json!({ "data": guard.duplicate(&ids) }))
        }
        ("POST", "/files/move") => {
            let body = json_body(req);
            let ids = str_ids(&body, "nodeIds");
            json_response(200, &json!({ "data": guard.move_nodes(&ids, parent_of(&body, "targetParentId")) }))
        }
        ("POST", "/files/copy") => {
            let body = json_body(req);
            let ids = str_ids(&body, "nodeIds");
            json_response(201, &json!({ "data": guard.copy_nodes(&ids, parent_of(&body, "targetParentId")) }))
        }
        ("POST", "/files/trash") => {
            let ids = str_ids(&json_body(req), "nodeIds");
            guard.trash(&ids);
            json_response(200, &json!({ "data": { "trashed": ids.len() } }))
        }
        ("POST", "/files/restore") => {
            let ids = str_ids(&json_body(req), "nodeIds");
            guard.restore(&ids);
            json_response(200, &json!({ "data": { "restored": ids.len() } }))
        }
        ("POST", "/files/compress") => {
            let body = json_body(req);
            let ids = str_ids(&body, "nodeIds");
            let name = body.get("archiveName").and_then(Value::as_str);
            match guard.compress(&ids, parent_of(&body, "parentId"), name) {
                Ok(node) => json_response(201, &json!({ "data": node })),
                Err(e) => text_response(400, &e),
            }
        }
        ("DELETE", "/files") => {
            let ids = str_ids(&json_body(req), "nodeIds");
            guard.delete(&ids);
            json_response(200, &json!({ "data": { "deleted": ids.len() } }))
        }
        ("DELETE", "/trash") => {
            guard.empty_trash();
            json_response(200, &json!({ "data": { "deleted": true } }))
        }
        ("PATCH", "/files/favorite") => {
            let body = json_body(req);
            let starred = body.get("starred").and_then(Value::as_bool).unwrap_or(false);
            json_response(200, &json!({ "data": guard.favorite(&str_ids(&body, "nodeIds"), starred) }))
        }
        ("POST", "/reset") => match guard.reset() {
            Ok(_) => json_response(200, &json!({ "data": { "success": true } })),
            Err(e) => text_response(500, &e),
        },

        // ---------- 单节点操作（带 :id 的路由，通用 /files/:id 放最后） ----------
        ("POST", p) if p.starts_with("/files/") && p.ends_with("/share-token") => {
            let id = path_middle(p, "/files/", "/share-token");
            match guard.share_token(id) {
                Ok(v) => json_response(200, &json!({ "data": v })),
                Err(_) => text_response(404, "文件不存在"),
            }
        }
        ("POST", p) if p.starts_with("/files/") && p.ends_with("/extract") => {
            let id = path_middle(p, "/files/", "/extract");
            match guard.extract(id) {
                Ok(node) => json_response(201, &json!({ "data": node })),
                Err(e) => text_response(if e == "归档文件不存在" { 404 } else { 400 }, &e),
            }
        }
        ("PATCH", p) if p.starts_with("/files/") && p.ends_with("/rename") => {
            let id = path_middle(p, "/files/", "/rename");
            let body = json_body(req);
            let name = body.get("name").and_then(Value::as_str).unwrap_or("");
            if name.is_empty() {
                return json_response(200, &json!({ "data": guard.get_node(id) }));
            }
            match guard.rename(id, name) {
                Ok(node) => json_response(200, &json!({ "data": node })),
                Err(e) => text_response(404, &e),
            }
        }
        ("PATCH", p) if p.starts_with("/files/") && p.ends_with("/notes") => {
            let id = path_middle(p, "/files/", "/notes");
            let body = json_body(req);
            let notes = body.get("notes").and_then(Value::as_str).unwrap_or("");
            match guard.notes(id, notes) {
                Ok(node) => json_response(200, &json!({ "data": node })),
                Err(e) => text_response(404, &e),
            }
        }
        ("GET", p) if p.starts_with("/files/") && p.ends_with("/path") => {
            let id = path_middle(p, "/files/", "/path");
            json_response(200, &json!({ "data": guard.get_path(id) }))
        }
        ("GET", p) if p.starts_with("/files/") && p.ends_with("/content") => {
            let id = path_middle(p, "/files/", "/content");
            match guard.get_content(id) {
                Ok(v) => json_response(200, &json!({ "data": v })),
                Err(e) => text_response(404, &e),
            }
        }
        ("PUT", p) if p.starts_with("/files/") && p.ends_with("/content") => {
            let id = path_middle(p, "/files/", "/content");
            let body = json_body(req);
            let content = body.get("content").and_then(Value::as_str).unwrap_or("");
            let encoding = body.get("encoding").and_then(Value::as_str).unwrap_or("utf-8");
            match guard.save_content(id, content, encoding) {
                Ok(node) => json_response(200, &json!({ "data": node })),
                Err(e) => text_response(404, &e),
            }
        }
        ("GET", p) if p.starts_with("/files/") && p.ends_with("/download") => {
            let id = path_middle(p, "/files/", "/download");
            handle_download(&guard, id)
        }
        ("GET", p) if p.starts_with("/files/") => {
            let id = &p["/files/".len()..];
            json_response(200, &json!({ "data": guard.get_node(id) }))
        }
        _ => text_response(404, "Not Found"),
    }
}

fn path_middle<'a>(path: &'a str, prefix: &str, suffix: &str) -> &'a str {
    let start = path.find(prefix).map(|i| i + prefix.len()).unwrap_or(0);
    let end = path.rfind(suffix).unwrap_or(path.len());
    &path[start..end]
}

fn handle_multipart_upload(req: &Request, guard: &Store) -> (u16, String, Vec<u8>) {
    let boundary = match req.headers.get("content-type").and_then(|ct| {
        ct.split("boundary=")
            .nth(1)
            .map(|s| s.trim().trim_matches('"').to_string())
    }) {
        Some(b) => b,
        None => return text_response(400, "缺少 multipart boundary"),
    };
    let parts = parse_multipart(&req.body, &boundary);
    let parent_id = parts
        .iter()
        .find(|p| p.name == "parentId")
        .map(|p| String::from_utf8_lossy(&p.data).to_string())
        .filter(|s| s != "root" && !s.is_empty());
    let mut created = Vec::new();
    for part in parts.iter().filter(|p| p.name == "files") {
        let name = part
            .filename
            .clone()
            .unwrap_or_else(|| "未命名文件".to_string());
        let tmp = std::env::temp_dir().join(format!("filehub-multipart-{}", uuid::Uuid::new_v4()));
        if std::fs::write(&tmp, &part.data).is_err() {
            continue;
        }
        match guard.upload_from_path(&tmp, parent_id.as_deref(), &name) {
            Ok(node) => created.push(node),
            Err(_) => {}
        }
        let _ = std::fs::remove_file(&tmp);
    }
    json_response(201, &json!({ "data": created }))
}

struct MultipartPart {
    name: String,
    filename: Option<String>,
    data: Vec<u8>,
}

fn parse_multipart(body: &[u8], boundary: &str) -> Vec<MultipartPart> {
    let delimiter = format!("--{}", boundary);
    let end_delimiter = format!("--{}--", boundary);
    let mut parts = Vec::new();
    let mut pos = 0;
    while pos < body.len() {
        let start = match find_bytes(body, delimiter.as_bytes(), pos) {
            Some(i) => i + delimiter.len(),
            None => break,
        };
        if body.get(start..start + 2) == Some(b"--") {
            break;
        }
        let header_end = match find_bytes(body, b"\r\n\r\n", start) {
            Some(i) => i,
            None => break,
        };
        let header = String::from_utf8_lossy(&body[start..header_end]).to_string();
        let data_start = header_end + 4;
        let next = find_bytes(body, delimiter.as_bytes(), data_start).unwrap_or(body.len());
        let mut data_end = next;
        if data_end >= 2 && &body[data_end - 2..data_end] == b"\r\n" {
            data_end -= 2;
        }
        let name = header
            .split("name=\"")
            .nth(1)
            .and_then(|s| s.split('"').next())
            .unwrap_or("")
            .to_string();
        let filename = header
            .split("filename=\"")
            .nth(1)
            .and_then(|s| s.split('"').next())
            .map(str::to_string);
        parts.push(MultipartPart {
            name,
            filename,
            data: body[data_start..data_end].to_vec(),
        });
        pos = next;
        if pos >= body.len() || find_bytes(body, end_delimiter.as_bytes(), pos).is_none() {
            break;
        }
    }
    parts
}

fn find_bytes(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from > haystack.len() {
        return None;
    }
    (from..=haystack.len() - needle.len()).find(|&i| &haystack[i..i + needle.len()] == needle)
}

fn handle_download(guard: &Store, id: &str) -> (u16, String, Vec<u8>) {
    let node = match guard.get_node(id) {
        Some(n) => n,
        None => return text_response(404, "文件不存在"),
    };
    let name = node.get("name").and_then(Value::as_str).unwrap_or("download");
    let kind = node.get("kind").and_then(Value::as_str).unwrap_or("file");
    if kind == "folder" {
        let manifest = json!({
            "folder": name,
            "exportedAt": crate::store::now_public(),
            "children": guard.list_directory(Some(id), None, None, None, None),
        });
        let body = serde_json::to_vec_pretty(&manifest).unwrap_or_default();
        let headers = format!(
            "Content-Type: application/json; charset=utf-8\r\nContent-Disposition: attachment; filename*=UTF-8''{}\r\n\r\n",
            percent_encode(&format!("{}-manifest.json", name))
        );
        let mut out = headers.into_bytes();
        out.extend_from_slice(&body);
        return (200, "binary".to_string(), out);
    }
    let mime = node.get("mimeType").and_then(Value::as_str).unwrap_or("application/octet-stream");
    let data = guard.download_data(id).map(|(_, d)| d).unwrap_or_default();
    let headers = format!(
        "Content-Type: {}\r\nContent-Disposition: attachment; filename*=UTF-8''{}\r\n\r\n",
        mime,
        percent_encode(name)
    );
    let mut out = headers.into_bytes();
    out.extend_from_slice(&data);
    (200, "binary".to_string(), out)
}

fn handle_share(store: &Arc<Mutex<Store>>, token: &str) -> (u16, String, Vec<u8>) {
    let guard = match store.lock() {
        Ok(g) => g,
        Err(_) => return text_response(500, "store lock error"),
    };
    match guard.resolve_share(token) {
        Some((id, row)) => {
            let data = guard.download_data(&id).map(|(_, d)| d).unwrap_or_default();
            let mime = row.mime_type;
            let mut out = format!(
                "Content-Type: {}\r\nContent-Disposition: attachment; filename*=UTF-8''{}\r\n\r\n",
                mime,
                percent_encode(&row.name)
            ).into_bytes();
            out.extend_from_slice(&data);
            (200, "binary".to_string(), out)
        }
        None => text_response(401, "分享链接无效或已过期"),
    }
}

fn lan_address() -> Option<String> {
    use std::net::UdpSocket;
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    socket.local_addr().ok().map(|a| a.ip().to_string())
}

fn percent_encode(s: &str) -> String {
    let mut out = String::new();
    for byte in s.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

fn json_response(status: u16, value: &Value) -> (u16, String, Vec<u8>) {
    (
        status,
        "application/json; charset=utf-8".to_string(),
        serde_json::to_vec(value).unwrap_or_default(),
    )
}

fn text_response(status: u16, text: &str) -> (u16, String, Vec<u8>) {
    (status, "text/plain; charset=utf-8".to_string(), text.as_bytes().to_vec())
}

fn write_response(stream: &mut TcpStream, status: u16, content_type: &str, body: &[u8]) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        201 => "Created",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        409 => "Conflict",
        500 => "Internal Server Error",
        _ => "OK",
    };
    let header = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Max-Age: 86400\r\nConnection: close\r\n\r\n",
        status,
        reason,
        content_type,
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}
