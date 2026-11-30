use serde::{Deserialize, Serialize};
use tauri::State;

use crate::paths::AppPaths;
use crate::state::AppState;

const KEYRING_SERVICE: &str = "berkelium-io";
const KEYRING_USER: &str = "huggingface_token";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TokenStatus {
    pub configured: bool,
    pub session_only: bool,
}

pub trait SecretStore: Send + Sync {
    fn set(&self, token: &str) -> Result<bool, String>;
    fn get(&self) -> Option<String>;
    fn clear(&self) -> Result<(), String>;
}

pub struct KeyringSecretStore;

impl SecretStore for KeyringSecretStore {
    fn set(&self, token: &str) -> Result<bool, String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
            .map_err(|e| format!("keyring init error: {e}"))?;
        entry
            .set_password(token)
            .map_err(|e| format!("keyring write error: {e}"))?;
        Ok(true)
    }

    fn get(&self) -> Option<String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()?;
        entry.get_password().ok().filter(|s| !s.trim().is_empty())
    }

    fn clear(&self) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
            .map_err(|e| format!("keyring init error: {e}"))?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("keyring delete error: {e}")),
        }
    }
}

pub fn set_hf_token_with_store(
    store: &dyn SecretStore,
    state: &AppState,
    token: &str,
) -> Result<TokenStatus, String> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("Token cannot be empty.".to_string());
    }

    match store.set(trimmed) {
        Ok(persisted) => {
            *state
                .session_hf_token
                .lock()
                .expect("session token lock poisoned") = if persisted {
                None
            } else {
                Some(trimmed.to_string())
            };
            Ok(TokenStatus {
                configured: true,
                session_only: !persisted,
            })
        }
        Err(_) => {
            *state
                .session_hf_token
                .lock()
                .expect("session token lock poisoned") = Some(trimmed.to_string());
            Ok(TokenStatus {
                configured: true,
                session_only: true,
            })
        }
    }
}

pub fn clear_hf_token_with_store(
    store: &dyn SecretStore,
    state: &AppState,
) -> Result<TokenStatus, String> {
    *state
        .session_hf_token
        .lock()
        .expect("session token lock poisoned") = None;
    let _ = store.clear();
    Ok(TokenStatus {
        configured: false,
        session_only: false,
    })
}

pub fn get_hf_token_with_store(store: &dyn SecretStore, state: &AppState) -> Option<String> {
    if let Some(session) = state
        .session_hf_token
        .lock()
        .expect("session token lock poisoned")
        .clone()
    {
        return Some(session);
    }
    store.get()
}

pub fn has_hf_token(state: &AppState) -> bool {
    get_hf_token_with_store(&KeyringSecretStore, state).is_some()
}

pub fn get_hf_token(state: &AppState) -> Option<String> {
    get_hf_token_with_store(&KeyringSecretStore, state)
}

pub fn redact_secret(line: &str, secret: Option<&str>) -> String {
    let redacted = match secret {
        Some(tok) if !tok.is_empty() => line.replace(tok, "[REDACTED]"),
        _ => line.to_string(),
    };
    redact_hf_tokens(&redacted)
}

/// Masks any `hf_<token>` substrings (at least 10 alphanumeric/underscore chars)
/// so leaked environment tokens never reach UI events or logs.
pub fn redact_hf_tokens(line: &str) -> String {
    let bytes = line.as_bytes();
    let mut out = String::with_capacity(line.len());
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i..].starts_with(b"hf_") {
            let mut end = i + 3;
            while end < bytes.len() && (bytes[end].is_ascii_alphanumeric() || bytes[end] == b'_') {
                end += 1;
            }
            if end - (i + 3) >= 10 {
                out.push_str("[REDACTED]");
                i = end;
                continue;
            }
        }
        let ch = line[i..].chars().next().expect("valid utf-8 boundary");
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

fn update_settings_token_flag(configured: bool) {
    let Some(paths) = AppPaths::resolve() else {
        return;
    };
    let Ok(raw) = std::fs::read_to_string(&paths.settings) else {
        return;
    };
    let Ok(mut val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return;
    };
    if let Some(obj) = val.as_object_mut() {
        obj.insert(
            "hf_token_configured".to_string(),
            serde_json::Value::Bool(configured),
        );
        let _ = crate::settings::atomic_write_json(&paths.settings, &val);
    }
}

#[tauri::command]
pub fn get_hf_token_status(state: State<'_, AppState>) -> TokenStatus {
    let session_only = state
        .session_hf_token
        .lock()
        .expect("session token lock poisoned")
        .is_some();
    TokenStatus {
        configured: session_only || KeyringSecretStore.get().is_some(),
        session_only,
    }
}

#[tauri::command]
pub fn set_hf_token(state: State<'_, AppState>, token: String) -> Result<TokenStatus, String> {
    let status = set_hf_token_with_store(&KeyringSecretStore, &state, &token)?;
    update_settings_token_flag(status.configured);
    Ok(status)
}

#[tauri::command]
pub fn clear_hf_token(state: State<'_, AppState>) -> Result<TokenStatus, String> {
    let status = clear_hf_token_with_store(&KeyringSecretStore, &state)?;
    update_settings_token_flag(false);
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex as StdMutex;

    struct FakeStore {
        value: StdMutex<Option<String>>,
        fail_set: bool,
    }

    impl SecretStore for FakeStore {
        fn set(&self, token: &str) -> Result<bool, String> {
            if self.fail_set {
                return Err("no keyring daemon".to_string());
            }
            *self.value.lock().unwrap() = Some(token.to_string());
            Ok(true)
        }

        fn get(&self) -> Option<String> {
            self.value.lock().unwrap().clone()
        }

        fn clear(&self) -> Result<(), String> {
            *self.value.lock().unwrap() = None;
            Ok(())
        }
    }

    #[test]
    fn keyring_store_saves_and_clears_token() {
        let store = FakeStore {
            value: StdMutex::new(None),
            fail_set: false,
        };
        let state = AppState::default();

        let status = set_hf_token_with_store(&store, &state, "hf_secret_123").unwrap();
        assert_eq!(
            status,
            TokenStatus {
                configured: true,
                session_only: false
            }
        );
        assert_eq!(
            get_hf_token_with_store(&store, &state).as_deref(),
            Some("hf_secret_123")
        );

        let cleared = clear_hf_token_with_store(&store, &state).unwrap();
        assert!(!cleared.configured);
        assert_eq!(get_hf_token_with_store(&store, &state), None);
    }

    #[test]
    fn falls_back_to_session_memory_when_keyring_unavailable() {
        let store = FakeStore {
            value: StdMutex::new(None),
            fail_set: true,
        };
        let state = AppState::default();

        let status = set_hf_token_with_store(&store, &state, "hf_mem_999").unwrap();
        assert_eq!(
            status,
            TokenStatus {
                configured: true,
                session_only: true
            }
        );
        assert_eq!(
            get_hf_token_with_store(&store, &state).as_deref(),
            Some("hf_mem_999")
        );
    }

    #[test]
    fn redact_secret_scrubs_token_from_log_lines() {
        let line = "Using HF_TOKEN=hf_secret_123 to fetch model";
        assert_eq!(
            redact_secret(line, Some("hf_secret_123")),
            "Using HF_TOKEN=[REDACTED] to fetch model"
        );
    }

    #[test]
    fn redact_hf_tokens_scrubs_untracked_hf_pattern() {
        let line = "Authorization: Bearer hf_AbCdEfGhIjKlMnOpQr1234";
        assert_eq!(redact_secret(line, None), "Authorization: Bearer [REDACTED]");
        assert_eq!(redact_hf_tokens("hf_short"), "hf_short");
    }
}
