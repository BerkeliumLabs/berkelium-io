use std::sync::atomic::Ordering;

use serde::Serialize;

use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct OpenFileResponse {
    pub path: Option<String>,
}

pub enum DialogError {
    AlreadyOpen,
}

/// Opens a native OS file picker filtered to `.litertlm` and `.task` model files.
/// Guarded by an in-flight flag so concurrent requests cannot flood native dialogs.
pub async fn open_model_file_dialog(state: &AppState) -> Result<OpenFileResponse, DialogError> {
    if state
        .dialog_open
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(DialogError::AlreadyOpen);
    }

    struct ResetGuard<'a>(&'a std::sync::atomic::AtomicBool);
    impl Drop for ResetGuard<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = ResetGuard(&state.dialog_open);

    let picked = rfd::AsyncFileDialog::new()
        .add_filter("LiteRT-LM Model", &["litertlm", "task"])
        .pick_file()
        .await;

    Ok(OpenFileResponse {
        path: picked.map(|f| f.path().to_string_lossy().into_owned()),
    })
}
