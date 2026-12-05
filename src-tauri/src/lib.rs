mod files;
mod git;
mod terminal;

use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

/// Tempo máximo de uma requisição inteira (conexão + resposta).
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// Tempo máximo para estabelecer a conexão.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Tamanho máximo da resposta carregada na memória (50 MB).
const MAX_RESPONSE_BYTES: usize = 50 * 1024 * 1024;

#[derive(Deserialize)]
pub struct HttpRequest {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
}

#[derive(Serialize)]
pub struct HttpResponse {
    status: u16,
    status_text: String,
    headers: Vec<(String, String)>,
    body: String,
    time_ms: u128,
    size: usize,
}

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(c) = CLIENT.get() {
        return Ok(c);
    }
    let c = reqwest::Client::builder()
        .user_agent("ReqLab/0.1")
        .timeout(REQUEST_TIMEOUT)
        .connect_timeout(CONNECT_TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(CLIENT.get_or_init(|| c))
}

/// Erros conhecidos viram códigos que o frontend traduz (ver `src/store.ts`).
fn map_err(e: reqwest::Error) -> String {
    if e.is_timeout() {
        format!("timeout:{}", REQUEST_TIMEOUT.as_secs())
    } else {
        e.to_string()
    }
}

/// Envia a requisição pelo Rust (reqwest): sem restrições de CORS do WebView.
#[tauri::command]
async fn send_request(req: HttpRequest) -> Result<HttpResponse, String> {
    let method = reqwest::Method::from_bytes(req.method.to_uppercase().as_bytes())
        .map_err(|e| format!("Invalid method: {e}"))?;

    let url = reqwest::Url::parse(&req.url).map_err(|e| format!("Invalid URL: {e}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!("Unsupported scheme: {}", url.scheme()));
    }

    let mut builder = client()?.request(method, url);
    for (k, v) in &req.headers {
        builder = builder.header(k, v);
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let started = Instant::now();
    let mut res = builder.send().await.map_err(map_err)?;

    // Recusa cedo quando o servidor já anuncia um corpo grande demais.
    if res.content_length().is_some_and(|n| n as usize > MAX_RESPONSE_BYTES) {
        return Err(format!("too_large:{MAX_RESPONSE_BYTES}"));
    }

    let status = res.status();
    let headers = res
        .headers()
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").to_string()))
        .collect();

    // Lê em blocos para interromper respostas sem Content-Length que passem do limite.
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(map_err)? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err(format!("too_large:{MAX_RESPONSE_BYTES}"));
        }
        bytes.extend_from_slice(&chunk);
    }
    let time_ms = started.elapsed().as_millis();

    Ok(HttpResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers,
        size: bytes.len(),
        body: String::from_utf8_lossy(&bytes).into_owned(),
        time_ms,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(terminal::Terminals::default())
        .invoke_handler(tauri::generate_handler![
            send_request,
            terminal::terminal_shells,
            terminal::terminal_spawn,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_kill,
            git::git_status,
            git::git_init,
            git::git_clone,
            git::git_set_remote,
            git::git_branches,
            files::collections_sync,
            files::collections_read,
            files::docs_write,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
