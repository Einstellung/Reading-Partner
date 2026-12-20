// The frontend-facing commands forward to the platform keepalive bridge.

use tauri::{command, AppHandle, Runtime};

use crate::models::KeepaliveStatus;
use crate::BackgroundKeepaliveExt;

#[command]
pub(crate) async fn begin<R: Runtime>(
    app: AppHandle<R>,
    title: String,
    subtitle: Option<String>,
    user_initiated: bool,
) -> KeepaliveStatus {
    app.background_keepalive()
        .begin(title, subtitle, user_initiated)
        .await
}

#[command]
pub(crate) async fn update<R: Runtime>(
    app: AppHandle<R>,
    title: String,
    subtitle: Option<String>,
) -> KeepaliveStatus {
    app.background_keepalive().update(title, subtitle).await
}

#[command]
pub(crate) async fn end<R: Runtime>(app: AppHandle<R>) -> KeepaliveStatus {
    app.background_keepalive().end().await
}

#[command]
pub(crate) async fn status<R: Runtime>(app: AppHandle<R>) -> KeepaliveStatus {
    app.background_keepalive().status().await
}
