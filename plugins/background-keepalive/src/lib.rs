// Short-term mobile background keepalive while an AI turn or delegated run is
// active on iOS (beginBackgroundTask + iOS 26 BGContinuedProcessingTask) and
// Android (shortService foreground service in the main process).

use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

pub use models::*;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod fallback;
#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile;

mod commands;
mod models;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use fallback::BackgroundKeepalive;
#[cfg(any(target_os = "android", target_os = "ios"))]
use mobile::BackgroundKeepalive;

/// Extensions to [`tauri::App`], [`tauri::AppHandle`] and [`tauri::Window`] to
/// access the background-keepalive API.
pub trait BackgroundKeepaliveExt<R: Runtime> {
    fn background_keepalive(&self) -> &BackgroundKeepalive<R>;
}

impl<R: Runtime, T: Manager<R>> crate::BackgroundKeepaliveExt<R> for T {
    fn background_keepalive(&self) -> &BackgroundKeepalive<R> {
        self.state::<BackgroundKeepalive<R>>().inner()
    }
}

/// Initializes the plugin.
///
/// The name given here matches `links` in Cargo.toml so the invoke prefix is
/// `plugin:background-keepalive|` and the ACL namespace is
/// `background-keepalive`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("background-keepalive")
        .invoke_handler(tauri::generate_handler![
            commands::begin,
            commands::update,
            commands::end,
            commands::status
        ])
        .setup(|app, api| {
            #[cfg(any(target_os = "android", target_os = "ios"))]
            let keepalive = mobile::init(api)?;
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            let keepalive = fallback::init(app, api);
            app.manage(keepalive);
            Ok(())
        })
        .build()
}
