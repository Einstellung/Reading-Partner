// Desktop targets do not freeze the process when switching windows, so the
// plugin registers and answers "unsupported".

use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Runtime};

use crate::models::KeepaliveStatus;

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> BackgroundKeepalive<R> {
    BackgroundKeepalive(app.clone())
}

/// Desktop no-op handle.
pub struct BackgroundKeepalive<R: Runtime>(#[allow(dead_code)] AppHandle<R>);

impl<R: Runtime> BackgroundKeepalive<R> {
    pub async fn begin(
        &self,
        _title: String,
        _subtitle: Option<String>,
        _user_initiated: bool,
    ) -> KeepaliveStatus {
        KeepaliveStatus::unsupported()
    }

    pub async fn update(&self, _title: String, _subtitle: Option<String>) -> KeepaliveStatus {
        KeepaliveStatus::unsupported()
    }

    pub async fn end(&self) -> KeepaliveStatus {
        KeepaliveStatus::unsupported()
    }

    pub async fn status(&self) -> KeepaliveStatus {
        KeepaliveStatus::unsupported()
    }
}
