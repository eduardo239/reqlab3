//! Git por workspace: status, `git init` com estrutura inicial, `git clone` e remote `origin`.
//! Usa o `git` instalado no sistema (as credenciais e a config do usuário valem normalmente).

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

#[derive(Serialize)]
pub struct GitStatus {
    installed: bool,
    exists: bool,
    #[serde(rename = "isRepo")]
    is_repo: bool,
    branch: Option<String>,
    remote: Option<String>,
    changes: usize,
}

fn git(dir: Option<&Path>) -> Command {
    let mut cmd = Command::new("git");
    if let Some(d) = dir {
        cmd.arg("-C").arg(d);
    }
    // Nunca pede usuário/senha no terminal invisível: falha com mensagem em vez de travar.
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

fn run(mut cmd: Command) -> Result<String, String> {
    let out: Output = cmd.output().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound { "git_missing".to_string() } else { e.to_string() }
    })?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() { format!("git exited with {}", out.status) } else { err })
    }
}

fn workspace_dir(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path.trim());
    if p.as_os_str().is_empty() || !p.is_absolute() {
        return Err("invalid_path".into());
    }
    Ok(p)
}

/// Aceita só URLs de repositório (https, ssh ou `git@host:dono/repo`) — nada que o git leia como opção.
fn validate_url(url: &str) -> Result<String, String> {
    let u = url.trim();
    let ok_scheme = u.starts_with("https://") || u.starts_with("ssh://") || u.starts_with("git@");
    if !ok_scheme || u.chars().any(|c| c.is_whitespace() || c.is_control()) || u.len() > 500 {
        return Err("invalid_url".into());
    }
    Ok(u.to_string())
}

#[tauri::command]
pub async fn git_status(path: String) -> Result<GitStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let installed = run({
            let mut c = git(None);
            c.arg("--version");
            c
        })
        .is_ok();
        let dir = workspace_dir(&path)?;
        let exists = dir.is_dir();
        let is_repo = exists && dir.join(".git").exists();
        let mut status = GitStatus { installed, exists, is_repo, branch: None, remote: None, changes: 0 };
        if installed && is_repo {
            let q = |args: &[&str]| {
                let mut c = git(Some(&dir));
                c.args(args);
                run(c).ok().filter(|s| !s.is_empty())
            };
            status.branch = q(&["symbolic-ref", "--short", "HEAD"]);
            status.remote = q(&["remote", "get-url", "origin"]);
            status.changes = q(&["status", "--porcelain"]).map_or(0, |s| s.lines().count());
        }
        Ok(status)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct GitBranches {
    current: Option<String>,
    branches: Vec<String>,
}

/// Branch atual e branches locais (para o `git push -u origin <branch>` da barra do terminal).
#[tauri::command]
pub async fn git_branches(path: String) -> Result<GitBranches, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = workspace_dir(&path)?;
        if !dir.join(".git").exists() {
            return Err("not_repo".into());
        }
        let q = |args: &[&str]| {
            let mut c = git(Some(&dir));
            c.args(args);
            run(c)
        };
        let current = q(&["symbolic-ref", "--short", "HEAD"]).ok().filter(|s| !s.is_empty());
        let mut branches: Vec<String> = q(&["branch", "--format=%(refname:short)"])?
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(String::from)
            .collect();
        // Repo recém-criado ainda sem commits: a branch atual não aparece em `git branch`.
        if let Some(c) = &current
            && !branches.contains(c)
        {
            branches.insert(0, c.clone());
        }
        Ok(GitBranches { current, branches })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// `git init` na pasta do workspace (criando-a se preciso), branch `main` e,
/// opcionalmente, um README.md e um .gitignore iniciais.
#[tauri::command]
pub async fn git_init(path: String, name: String, scaffold: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = workspace_dir(&path)?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        if dir.join(".git").exists() {
            return Err("already_repo".into());
        }
        let mut init = git(Some(&dir));
        init.arg("init");
        run(init)?;
        // `init -b` só existe no git ≥ 2.28; isto funciona em qualquer versão num repo vazio.
        let mut head = git(Some(&dir));
        head.args(["symbolic-ref", "HEAD", "refs/heads/main"]);
        run(head)?;

        if scaffold {
            let readme = dir.join("README.md");
            if !readme.exists() {
                let title = if name.trim().is_empty() { "Workspace" } else { name.trim() };
                std::fs::write(&readme, format!("# {title}\n\nWorkspace do ReqLab.\n")).map_err(|e| e.to_string())?;
            }
            let ignore = dir.join(".gitignore");
            if !ignore.exists() {
                std::fs::write(&ignore, ".env\n.env.*\n*.local\n.DS_Store\nThumbs.db\nnode_modules/\n")
                    .map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// `git clone <url> <pasta>`. A pasta precisa não existir ou estar vazia.
#[tauri::command]
pub async fn git_clone(url: String, path: String) -> Result<(), String> {
    let url = validate_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        let dir = workspace_dir(&path)?;
        if dir.is_dir() && std::fs::read_dir(&dir).map_err(|e| e.to_string())?.next().is_some() {
            return Err("dir_not_empty".into());
        }
        if let Some(parent) = dir.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut c = git(None);
        c.arg("clone").arg("--").arg(&url).arg(&dir);
        run(c).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Define (ou troca) o remote `origin` do repositório do workspace.
#[tauri::command]
pub async fn git_set_remote(path: String, url: String) -> Result<(), String> {
    let url = validate_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        let dir = workspace_dir(&path)?;
        let has_origin = {
            let mut c = git(Some(&dir));
            c.args(["remote", "get-url", "origin"]);
            run(c).is_ok()
        };
        let mut c = git(Some(&dir));
        c.args(["remote", if has_origin { "set-url" } else { "add" }, "origin"]).arg(&url);
        run(c).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unsafe_urls() {
        assert!(validate_url("https://github.com/a/b.git").is_ok());
        assert!(validate_url("git@github.com:a/b.git").is_ok());
        assert!(validate_url("--upload-pack=touch /tmp/x").is_err());
        assert!(validate_url("file:///etc").is_err());
        assert!(validate_url("https://x/y z").is_err());
    }

    #[test]
    fn init_status_and_remote() {
        let dir = std::env::temp_dir().join(format!("reqlab-git-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.to_string_lossy().into_owned();
        tauri::async_runtime::block_on(async {
            git_init(path.clone(), "Test".into(), true).await.unwrap();
            assert_eq!(git_init(path.clone(), "Test".into(), true).await.unwrap_err(), "already_repo");
            let st = git_status(path.clone()).await.unwrap();
            assert!(st.is_repo);
            assert_eq!(st.branch.as_deref(), Some("main"));
            assert_eq!(st.changes, 2); // README.md + .gitignore
            git_set_remote(path.clone(), "https://github.com/a/b.git".into()).await.unwrap();
            git_set_remote(path.clone(), "git@github.com:a/c.git".into()).await.unwrap();
            let br = git_branches(path.clone()).await.unwrap();
            assert_eq!((br.current.as_deref(), br.branches), (Some("main"), vec!["main".to_string()]));
            let st = git_status(path.clone()).await.unwrap();
            assert_eq!(st.remote.as_deref(), Some("git@github.com:a/c.git"));
            assert_eq!(git_clone("https://github.com/a/b.git".into(), path.clone()).await.unwrap_err(), "dir_not_empty");
        });
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
