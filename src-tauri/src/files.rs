//! Coleções do workspace como arquivos JSON em `<pasta>/reqlab/collections/`,
//! para que sejam versionadas pelo Git junto com o resto do repositório.
//!
//! O frontend monta o conteúdo; aqui só se valida o nome do arquivo e se grava/lê
//! dentro dessa subpasta — nunca fora dela.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const SUBDIR: [&str; 2] = ["reqlab", "collections"];
const MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
pub struct CollectionFile {
    name: String,
    content: String,
}

/// Só `nome.json` simples: minúsculas, dígitos, `-`, `_` e `.` — sem separadores de pasta.
fn valid_name(name: &str) -> bool {
    name.len() <= 120
        && name.ends_with(".json")
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_' | '.'))
}

fn collections_dir(path: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(path.trim());
    if root.as_os_str().is_empty() || !root.is_absolute() {
        return Err("invalid_path".into());
    }
    // Não cria a pasta do workspace (um caminho digitado errado não deve virar pasta nova).
    if !root.is_dir() {
        return Err("folder_missing".into());
    }
    Ok(SUBDIR.iter().fold(root, |p, s| p.join(s)))
}

fn sync(dir: &Path, writes: Vec<CollectionFile>, deletes: Vec<String>, create_only: bool) -> Result<(), String> {
    if let Some(bad) = writes.iter().map(|f| &f.name).chain(deletes.iter()).find(|n| !valid_name(n)) {
        return Err(format!("invalid_file_name:{bad}"));
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    for f in writes {
        let target = dir.join(&f.name);
        if create_only && target.exists() {
            continue;
        }
        // Grava num temporário e renomeia: o arquivo nunca fica pela metade.
        let tmp = dir.join(format!(".{}.tmp", f.name));
        std::fs::write(&tmp, f.content.as_bytes()).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
    }
    for name in deletes {
        let target = dir.join(name);
        if target.is_file() {
            std::fs::remove_file(target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn read(dir: &Path) -> Result<Vec<CollectionFile>, String> {
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let meta = entry.metadata().map_err(|e| e.to_string())?;
        if !meta.is_file() || !valid_name(&name) || meta.len() > MAX_FILE_BYTES {
            continue;
        }
        let content = std::fs::read_to_string(entry.path()).map_err(|e| e.to_string())?;
        out.push(CollectionFile { name, content });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

/// Grava/remove arquivos de coleção (só em pastas que já são repositório Git). Com `create_only`, não sobrescreve arquivos existentes
/// (usado na primeira sincronização, para não apagar mudanças vindas de um `git pull`).
#[tauri::command]
pub async fn collections_sync(
    path: String,
    writes: Vec<CollectionFile>,
    deletes: Vec<String>,
    create_only: bool,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = collections_dir(&path)?;
        // Só grava dentro de repositórios Git: evita sujar uma pasta vazia antes de um `git clone`.
        if !PathBuf::from(path.trim()).join(".git").exists() {
            return Err("not_repo".into());
        }
        sync(&dir, writes, deletes, create_only)
    })
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn collections_read(path: String) -> Result<Vec<CollectionFile>, String> {
    tauri::async_runtime::spawn_blocking(move || read(&collections_dir(&path)?))
        .await
        .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------------------
// Documentação: `<pasta>/doc/` (Markdown + index.html gerados pelo frontend).

const DOC_DIR: &str = "doc";
/// Lista dos arquivos gerados na última vez — só esses podem ser removidos ao regenerar,
/// então arquivos escritos à mão dentro de `doc/` nunca são apagados.
const DOC_MANIFEST: &str = ".reqlab-docs.json";

#[derive(Deserialize)]
pub struct DocFile {
    path: String,
    content: String,
}

/// Caminho relativo seguro: até 2 níveis (`pasta/arquivo.md`), cada parte com o mesmo alfabeto de `valid_name`.
fn valid_doc_path(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    let file = parts.last().copied().unwrap_or("");
    let seg_ok = |s: &str| {
        !s.is_empty()
            && s.len() <= 120
            && !s.starts_with('.')
            && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    (1..=2).contains(&parts.len())
        && parts.iter().all(|s| seg_ok(s))
        && (file.ends_with(".md") || file.ends_with(".html"))
}

/// Grava só se o conteúdo mudou (não altera a data do arquivo nem gera ruído no Git).
fn write_if_changed(target: &Path, content: &str) -> Result<(), String> {
    if std::fs::read(target).is_ok_and(|old| old == content.as_bytes()) {
        return Ok(());
    }
    let tmp = target.with_extension("tmp");
    std::fs::write(&tmp, content.as_bytes()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, target).map_err(|e| e.to_string())
}

fn write_docs(root: &Path, files: Vec<DocFile>) -> Result<String, String> {
    if let Some(bad) = files.iter().find(|f| !valid_doc_path(&f.path)) {
        return Err(format!("invalid_file_name:{}", bad.path));
    }
    let dir = root.join(DOC_DIR);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let manifest = dir.join(DOC_MANIFEST);
    let previous: Vec<String> = std::fs::read_to_string(&manifest)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let new_paths: Vec<String> = files.iter().map(|f| f.path.clone()).collect();
    for f in files {
        let target = dir.join(&f.path);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        write_if_changed(&target, &f.content)?;
    }
    // Remove o que a geração anterior criou e não existe mais (requisição renomeada/excluída).
    for old in previous.iter().filter(|p| valid_doc_path(p) && !new_paths.contains(p)) {
        let target = dir.join(old);
        if target.is_file() {
            std::fs::remove_file(&target).map_err(|e| e.to_string())?;
        }
        if let Some(parent) = target.parent().filter(|p| *p != dir) {
            let _ = std::fs::remove_dir(parent); // só some se ficou vazia
        }
    }
    let json = serde_json::to_string_pretty(&new_paths).map_err(|e| e.to_string())?;
    write_if_changed(&manifest, &(json + "\n"))?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Grava a documentação em `<pasta do workspace>/doc/` e devolve o caminho da pasta.
/// `require_repo` (geração automática): só grava se a pasta for um repositório Git.
#[tauri::command]
pub async fn docs_write(path: String, files: Vec<DocFile>, require_repo: Option<bool>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(path.trim());
        if root.as_os_str().is_empty() || !root.is_absolute() {
            return Err("invalid_path".into());
        }
        if !root.is_dir() {
            return Err("folder_missing".into());
        }
        if require_repo.unwrap_or(false) && !root.join(".git").exists() {
            return Err("not_repo".into());
        }
        write_docs(&root, files)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn docs_paths_and_cleanup() {
        assert!(valid_doc_path("README.md"));
        assert!(valid_doc_path("products/01-list.md"));
        assert!(!valid_doc_path("../x.md"));
        assert!(!valid_doc_path("a/b/c.md"));
        assert!(!valid_doc_path("a/.hidden.md"));
        assert!(!valid_doc_path("x.sh"));

        let root = std::env::temp_dir().join(format!("reqlab-docs-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("doc")).unwrap();
        std::fs::write(root.join("doc/mine.md"), "manual").unwrap(); // escrito à mão: deve ficar
        let f = |p: &str| DocFile { path: p.into(), content: p.into() };
        write_docs(&root, vec![f("README.md"), f("col/01-a.md")]).unwrap();
        write_docs(&root, vec![f("README.md"), f("col2/01-b.md")]).unwrap();
        assert!(root.join("doc/col2/01-b.md").is_file());
        assert!(!root.join("doc/col").exists(), "pasta antiga vazia deve sumir");
        assert!(root.join("doc/mine.md").is_file());
        // Conteúdo igual: o arquivo não é regravado.
        let before = std::fs::metadata(root.join("doc/README.md")).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        write_docs(&root, vec![f("README.md"), f("col2/01-b.md")]).unwrap();
        assert_eq!(before, std::fs::metadata(root.join("doc/README.md")).unwrap().modified().unwrap());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn names_cannot_escape_the_folder() {
        assert!(valid_name("fake-store-products.json"));
        assert!(!valid_name("../x.json"));
        assert!(!valid_name("a/b.json"));
        assert!(!valid_name("..json"));
        assert!(!valid_name("x.txt"));
        assert!(!valid_name("Upper.json"));
    }

    #[test]
    fn sync_and_read_roundtrip() {
        let root = std::env::temp_dir().join(format!("reqlab-files-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let dir = collections_dir(root.to_str().unwrap()).unwrap();
        let f = |n: &str, c: &str| CollectionFile { name: n.into(), content: c.into() };

        sync(&dir, vec![f("a.json", "1"), f("b.json", "2")], vec![], false).unwrap();
        sync(&dir, vec![f("a.json", "changed")], vec![], true).unwrap(); // create_only: mantém
        sync(&dir, vec![], vec!["b.json".into()], false).unwrap();
        let files = read(&dir).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!((files[0].name.as_str(), files[0].content.as_str()), ("a.json", "1"));
        assert!(sync(&dir, vec![f("../evil.json", "x")], vec![], false).is_err());
        // Caminho absoluto que não existe (montado a partir do temp para valer também no Windows).
        let missing = root.join("definitely-not-here");
        assert_eq!(collections_dir(missing.to_str().unwrap()).unwrap_err(), "folder_missing");
        assert_eq!(collections_dir("relative/path").unwrap_err(), "invalid_path");
        std::fs::remove_dir_all(&root).unwrap();
    }
}
