mod files;
mod git;
mod secrets;
mod terminal;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::State;
use tokio::sync::oneshot;

/// Tempo máximo de uma requisição inteira (conexão + resposta).
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// Tempo máximo para estabelecer a conexão.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Tamanho máximo da resposta carregada na memória (50 MB).
const MAX_RESPONSE_BYTES: usize = 50 * 1024 * 1024;
/// Tamanho máximo de cada arquivo enviado no corpo (100 MB).
const MAX_UPLOAD_BYTES: u64 = 100 * 1024 * 1024;

#[derive(Deserialize)]
pub struct HttpRequest {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<Body>,
}

/// Corpo montado pelo frontend (`buildBody` em src/lib/http.ts).
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Body {
    /// JSON, texto, XML ou x-www-form-urlencoded já codificado.
    Text { content: String },
    /// multipart/form-data: campos de texto ou arquivos locais.
    Multipart { parts: Vec<FormPart> },
    /// Conteúdo de um arquivo local como corpo.
    File { path: String },
}

#[derive(Deserialize)]
struct FormPart {
    name: String,
    /// Texto do campo ou caminho do arquivo quando `file` é true.
    value: String,
    file: bool,
}

/// Lê um arquivo a enviar. Erros viram códigos que o frontend traduz (ver `src/store.ts`).
async fn read_upload(path: &str) -> Result<Vec<u8>, String> {
    let meta = tokio::fs::metadata(path).await.map_err(|_| format!("file_not_found:{path}"))?;
    if !meta.is_file() {
        return Err(format!("file_not_found:{path}"));
    }
    if meta.len() > MAX_UPLOAD_BYTES {
        return Err(format!("file_too_large:{MAX_UPLOAD_BYTES}:{path}"));
    }
    tokio::fs::read(path).await.map_err(|e| format!("{path}: {e}"))
}

/// Tipo MIME pela extensão (só os mais comuns; o resto vai como octet-stream).
fn mime_for(path: &str) -> &'static str {
    let ext = std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "json" => "application/json",
        "xml" => "application/xml",
        "txt" | "log" => "text/plain",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "zip" => "application/zip",
        _ => "application/octet-stream",
    }
}

async fn multipart_form(parts: Vec<FormPart>) -> Result<reqwest::multipart::Form, String> {
    let mut form = reqwest::multipart::Form::new();
    for p in parts {
        form = if p.file {
            let bytes = read_upload(&p.value).await?;
            let file_name = std::path::Path::new(&p.value)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let part = reqwest::multipart::Part::bytes(bytes)
                .file_name(file_name)
                .mime_str(mime_for(&p.value))
                .map_err(|e| e.to_string())?;
            form.part(p.name, part)
        } else {
            form.text(p.name, p.value)
        };
    }
    Ok(form)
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

/// Versão do app (de package.json, via tauri.conf.json), preenchida no `setup`.
static APP_VERSION: OnceLock<String> = OnceLock::new();

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(c) = CLIENT.get() {
        return Ok(c);
    }
    let c = reqwest::Client::builder()
        .user_agent(format!(
            "ReqLab/{}",
            APP_VERSION.get().map(String::as_str).unwrap_or(env!("CARGO_PKG_VERSION"))
        ))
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

/// Requisições em andamento: id da chamada -> sinal de cancelamento.
#[derive(Default)]
struct InFlight(Mutex<HashMap<String, oneshot::Sender<()>>>);

/// Envia a requisição pelo Rust (reqwest): sem restrições de CORS do WebView.
/// `id` identifica a chamada para `cancel_request`.
#[tauri::command]
async fn send_request(id: String, req: HttpRequest, inflight: State<'_, InFlight>) -> Result<HttpResponse, String> {
    let (tx, rx) = oneshot::channel();
    inflight.0.lock().unwrap().insert(id.clone(), tx);
    // Ao cancelar, o futuro da requisição é descartado e a conexão é fechada.
    let result = tokio::select! {
        r = perform(req) => r,
        _ = rx => Err("cancelled".to_string()),
    };
    inflight.0.lock().unwrap().remove(&id);
    result
}

/// Cancela uma requisição em andamento. Não faz nada se ela já terminou.
#[tauri::command]
fn cancel_request(id: String, inflight: State<'_, InFlight>) {
    if let Some(tx) = inflight.0.lock().unwrap().remove(&id) {
        let _ = tx.send(());
    }
}

async fn perform(req: HttpRequest) -> Result<HttpResponse, String> {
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
    builder = match req.body {
        None => builder,
        Some(Body::Text { content }) => builder.body(content),
        Some(Body::File { path }) => builder.body(read_upload(&path).await?),
        Some(Body::Multipart { parts }) => builder.multipart(multipart_form(parts).await?),
    };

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
        .setup(|app| {
            let _ = APP_VERSION.set(app.package_info().version.to_string());
            // Atualização automática (só desktop): lê o latest.json da última release publicada.
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }
            Ok(())
        })
        .manage(terminal::Terminals::default())
        .manage(InFlight::default())
        .invoke_handler(tauri::generate_handler![
            send_request,
            cancel_request,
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
            secrets::secrets_load,
            secrets::secrets_apply,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::mime_for;

    /// A versão vem do package.json (tauri.conf.json aponta para ele) e precisa bater com o Cargo.toml.
    /// Lê os arquivos direto: chamar `generate_context!()` de novo aqui duplica o símbolo do
    /// Info.plist no macOS.
    #[test]
    fn version_lives_in_package_json() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["version"], "../package.json");
        let pkg: serde_json::Value = serde_json::from_str(include_str!("../../package.json")).unwrap();
        assert_eq!(pkg["version"], env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn mime_by_extension() {
        assert_eq!(mime_for("/tmp/photo.PNG"), "image/png");
        assert_eq!(mime_for("C:\\docs\\report.pdf"), "application/pdf");
        assert_eq!(mime_for("data.bin"), "application/octet-stream");
        assert_eq!(mime_for("no-extension"), "application/octet-stream");
    }
}
