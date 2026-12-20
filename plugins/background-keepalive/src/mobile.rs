// Forward asynchronously to the iOS/Android keepalive bridges. Fold bridge
// failures into the status payload so callers never fail on keepalive.

use serde::de::DeserializeOwned;
use tauri::{
    plugin::{mobile::PluginInvokeError, PluginApi, PluginHandle},
    Runtime,
};

use crate::models::{BeginArgs, EmptyArgs, KeepaliveStatus, UpdateArgs};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_background_keepalive);

pub fn init<R: Runtime, C: DeserializeOwned>(
    api: PluginApi<R, C>,
) -> Result<BackgroundKeepalive<R>, PluginInvokeError> {
    #[cfg(target_os = "android")]
    let handle = api.register_android_plugin(
        "com.xinyuan.readingpartner.keepalive",
        "BackgroundKeepalivePlugin",
    )?;
    #[cfg(target_os = "ios")]
    let handle = api.register_ios_plugin(init_plugin_background_keepalive)?;

    Ok(BackgroundKeepalive(handle))
}

/// Access to the mobile background-keepalive bridge.
pub struct BackgroundKeepalive<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> BackgroundKeepalive<R> {
    pub async fn begin(
        &self,
        title: String,
        subtitle: Option<String>,
        user_initiated: bool,
    ) -> KeepaliveStatus {
        self.0
            .run_mobile_plugin_async(
                "begin",
                BeginArgs {
                    title,
                    subtitle,
                    user_initiated,
                },
            )
            .await
            .unwrap_or_else(|e| KeepaliveStatus::failed(e.to_string()))
    }

    pub async fn update(&self, title: String, subtitle: Option<String>) -> KeepaliveStatus {
        self.0
            .run_mobile_plugin_async("update", UpdateArgs { title, subtitle })
            .await
            .unwrap_or_else(|e| KeepaliveStatus::failed(e.to_string()))
    }

    pub async fn end(&self) -> KeepaliveStatus {
        self.0
            .run_mobile_plugin_async("end", EmptyArgs {})
            .await
            .unwrap_or_else(|e| KeepaliveStatus::failed(e.to_string()))
    }

    pub async fn status(&self) -> KeepaliveStatus {
        self.0
            .run_mobile_plugin_async("status", EmptyArgs {})
            .await
            .unwrap_or_else(|e| KeepaliveStatus::failed(e.to_string()))
    }
}
