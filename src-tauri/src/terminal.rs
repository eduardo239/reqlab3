//! Terminal integrado: detecta os shells instalados e roda cada sessão num PTY.
//!
//! O frontend só escolhe um shell pelo `id` devolvido por `terminal_shells`; o caminho
//! do executável é resolvido aqui, então a interface não consegue iniciar programas arbitrários.

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::State;

#[derive(Serialize, Clone)]
pub struct ShellInfo {
    id: String,
    name: String,
    path: String,
    #[serde(rename = "isDefault")]
    is_default: bool,
}

#[derive(Serialize, Clone)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum TermEvent {
    Data { data: String },
    Exit,
}

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

#[derive(Default)]
pub struct Terminals {
    next_id: AtomicU32,
    sessions: Arc<Mutex<HashMap<u32, Session>>>,
}

/// Procura um executável no PATH.
fn which(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    let exts: &[&str] = if cfg!(windows) { &[".exe", ".cmd", ".bat"] } else { &[""] };
    std::env::split_paths(&path).find_map(|dir| {
        exts.iter()
            .map(|ext| dir.join(format!("{name}{ext}")))
            .find(|p| p.is_file())
    })
}

#[cfg(not(windows))]
fn detect_shells() -> Vec<ShellInfo> {
    let default = std::env::var("SHELL").ok();
    let mut out: Vec<ShellInfo> = Vec::new();
    for (id, name) in [("zsh", "zsh"), ("bash", "bash"), ("fish", "fish"), ("sh", "sh")] {
        if let Some(p) = which(id) {
            let path = p.to_string_lossy().into_owned();
            let is_default = default
                .as_deref()
                .is_some_and(|d| std::path::Path::new(d).file_name() == p.file_name());
            out.push(ShellInfo { id: id.into(), name: name.into(), path, is_default });
        }
    }
    // Sem $SHELL reconhecido: o primeiro da lista vira o padrão.
    if !out.iter().any(|s| s.is_default)
        && let Some(first) = out.first_mut()
    {
        first.is_default = true;
    }
    out
}

#[cfg(windows)]
fn detect_shells() -> Vec<ShellInfo> {
    let env = |k: &str| std::env::var(k).ok().map(PathBuf::from);
    let system32 = env("SystemRoot").map(|r| r.join("System32"));
    let mut out: Vec<ShellInfo> = Vec::new();
    let mut push = |id: &str, name: &str, path: Option<PathBuf>| {
        if let Some(p) = path.filter(|p| p.is_file()) {
            out.push(ShellInfo { id: id.into(), name: name.into(), path: p.to_string_lossy().into_owned(), is_default: false });
        }
    };
    push("pwsh", "PowerShell 7", which("pwsh"));
    push(
        "powershell",
        "Windows PowerShell",
        system32.as_ref().map(|s| s.join("WindowsPowerShell\\v1.0\\powershell.exe")),
    );
    push("cmd", "Command Prompt", env("ComSpec").or_else(|| system32.as_ref().map(|s| s.join("cmd.exe"))));
    let git_bash = ["ProgramFiles", "ProgramFiles(x86)", "LocalAppData"]
        .iter()
        .filter_map(|k| env(k))
        .flat_map(|base| [base.join("Git\\bin\\bash.exe"), base.join("Programs\\Git\\bin\\bash.exe")])
        .find(|p| p.is_file());
    push("gitbash", "Git Bash", git_bash);
    push("wsl", "WSL", system32.as_ref().map(|s| s.join("wsl.exe")));
    if let Some(first) = out.first_mut() {
        first.is_default = true;
    }
    out
}

#[tauri::command]
pub fn terminal_shells() -> Vec<ShellInfo> {
    detect_shells()
}

/// Envia a saída do PTY sem quebrar caracteres UTF-8 divididos entre leituras.
fn pump(mut reader: Box<dyn Read + Send>, channel: Channel<TermEvent>) {
    let mut buf = [0u8; 8192];
    let mut pending: Vec<u8> = Vec::new();
    loop {
        match reader.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                pending.extend_from_slice(&buf[..n]);
                let valid = match std::str::from_utf8(&pending) {
                    Ok(_) => pending.len(),
                    // Sequência incompleta no fim: guarda para a próxima leitura.
                    Err(e) if e.error_len().is_none() => e.valid_up_to(),
                    Err(_) => pending.len(),
                };
                if valid == 0 {
                    continue;
                }
                let data = String::from_utf8_lossy(&pending[..valid]).into_owned();
                pending.drain(..valid);
                if channel.send(TermEvent::Data { data }).is_err() {
                    break;
                }
            }
        }
    }
    let _ = channel.send(TermEvent::Exit);
}

#[tauri::command]
pub fn terminal_spawn(
    state: State<'_, Terminals>,
    shell: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    on_event: Channel<TermEvent>,
) -> Result<u32, String> {
    let info = detect_shells()
        .into_iter()
        .find(|s| s.id == shell)
        .ok_or_else(|| format!("Shell not available: {shell}"))?;

    let pty = native_pty_system()
        .openpty(PtySize { rows: rows.max(2), cols: cols.max(2), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())?;

    let mut cmd = CommandBuilder::new(&info.path);
    if cfg!(not(windows)) && info.id != "sh" {
        cmd.arg("-l"); // shell de login: carrega ~/.zprofile, ~/.bash_profile etc.
    }
    let dir = cwd
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from));
    if let Some(dir) = dir {
        cmd.cwd(dir);
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");

    let child = pty.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pty.slave);
    let reader = pty.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pty.master.take_writer().map_err(|e| e.to_string())?;

    let id = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    state
        .sessions
        .lock()
        .map_err(|e| e.to_string())?
        .insert(id, Session { master: pty.master, writer, child });

    let sessions = Arc::clone(&state.sessions);
    std::thread::spawn(move || {
        pump(reader, on_event);
        // O shell terminou (ex.: `exit`): libera a sessão e recolhe o processo.
        let session = sessions.lock().ok().and_then(|mut m| m.remove(&id));
        if let Some(mut s) = session {
            let _ = s.child.wait();
        }
    });
    Ok(id)
}

#[tauri::command]
pub fn terminal_write(state: State<'_, Terminals>, id: u32, data: String) -> Result<(), String> {
    let mut map = state.sessions.lock().map_err(|e| e.to_string())?;
    let s = map.get_mut(&id).ok_or("Terminal closed")?;
    s.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
    s.writer.flush().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn terminal_resize(state: State<'_, Terminals>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    let map = state.sessions.lock().map_err(|e| e.to_string())?;
    if let Some(s) = map.get(&id) {
        s.master
            .resize(PtySize { rows: rows.max(2), cols: cols.max(2), pixel_width: 0, pixel_height: 0 })
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn terminal_kill(state: State<'_, Terminals>, id: u32) -> Result<(), String> {
    let session = state.sessions.lock().map_err(|e| e.to_string())?.remove(&id);
    if let Some(mut s) = session {
        let _ = s.child.kill();
        let _ = s.child.wait();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn detects_at_least_one_default_shell() {
        let shells = super::detect_shells();
        assert!(!shells.is_empty());
        assert_eq!(shells.iter().filter(|s| s.is_default).count(), 1);
    }
}
