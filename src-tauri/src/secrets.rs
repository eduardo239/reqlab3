//! Valores das variáveis secretas no cofre de senhas do sistema
//! (Gerenciador de Credenciais no Windows, Secret Service no Linux, Keychain no macOS).
//!
//! Cada segredo é uma entrada separada (serviço "ReqLab", conta = id do segredo): o
//! Gerenciador de Credenciais do Windows limita cada entrada a ~2,5 KB.

use keyring::{Entry, Error};
use std::collections::HashMap;

const SERVICE: &str = "ReqLab";

fn entry(id: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, id).map_err(|e| e.to_string())
}

/// Lê os segredos pedidos. Os que não existem no cofre ficam fora do resultado.
#[tauri::command]
pub async fn secrets_load(ids: Vec<String>) -> Result<HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = HashMap::new();
        for id in ids {
            match entry(&id)?.get_password() {
                Ok(v) => {
                    out.insert(id, v);
                }
                Err(Error::NoEntry) => {}
                Err(e) => return Err(e.to_string()),
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Grava (`set`) e apaga (`delete`) segredos.
#[tauri::command]
pub async fn secrets_apply(set: Vec<(String, String)>, delete: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        for (id, value) in set {
            entry(&id)?.set_password(&value).map_err(|e| e.to_string())?;
        }
        for id in delete {
            match entry(&id)?.delete_credential() {
                Ok(()) | Err(Error::NoEntry) => {}
                Err(e) => return Err(e.to_string()),
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
