// The camelCase payloads shared by the native background-keepalive bridges.

use serde::{Deserialize, Serialize};

/// Arguments of `begin`. `user_initiated` marks foreground work started
/// directly by the user (eligible for iOS 26 BGContinuedProcessingTask and
/// Android shortService foreground service).
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BeginArgs {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub user_initiated: bool,
}

/// Arguments of `update`: refresh the user-visible progress title/subtitle.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateArgs {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
}

/// Empty object passed to zero-argument mobile commands so both Swift and
/// Kotlin receive `{}`.
#[derive(Debug, Clone, Default, Serialize)]
pub struct EmptyArgs {}

/// Current native keepalive state. Every command resolves with one of these
/// and never rejects.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeepaliveStatus {
    pub active: bool,
    pub mode: String,
    #[serde(default)]
    pub bg_task_active: bool,
    #[serde(default)]
    pub continued_active: bool,
    #[serde(default)]
    pub continued_pending: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub continued_error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remaining_seconds: Option<f64>,
    #[serde(default)]
    pub expired_count: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl KeepaliveStatus {
    pub fn unsupported() -> Self {
        Self {
            active: false,
            mode: "unsupported".into(),
            ..Self::default()
        }
    }

    pub fn failed(error: impl Into<String>) -> Self {
        Self {
            active: false,
            mode: "error".into(),
            error: Some(error.into()),
            ..Self::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn begin_args_uses_camel_case() {
        let args = BeginArgs {
            title: "Lumen is working".into(),
            subtitle: Some("Thinking...".into()),
            user_initiated: true,
        };
        let value = serde_json::to_value(&args).unwrap();
        assert_eq!(value["title"], "Lumen is working");
        assert_eq!(value["subtitle"], "Thinking...");
        assert_eq!(value["userInitiated"], true);
        assert!(value.get("user_initiated").is_none());
    }

    #[test]
    fn update_args_omits_missing_subtitle() {
        let args = UpdateArgs {
            title: "Lumen is working".into(),
            subtitle: None,
        };
        let value = serde_json::to_value(&args).unwrap();
        assert_eq!(value["title"], "Lumen is working");
        assert!(value.get("subtitle").is_none());
    }

    #[test]
    fn status_round_trips_camel_case() {
        let json = r#"{
            "active": true,
            "mode": "ios-continued",
            "bgTaskActive": true,
            "continuedActive": true,
            "continuedPending": false,
            "remainingSeconds": 27.5,
            "expiredCount": 1
        }"#;
        let status: KeepaliveStatus = serde_json::from_str(json).unwrap();
        assert_eq!(status.mode, "ios-continued");
        assert!(status.active);
        assert!(status.bg_task_active);
        assert!(status.continued_active);
        assert!(!status.continued_pending);
        assert_eq!(status.remaining_seconds, Some(27.5));
        assert_eq!(status.expired_count, 1);

        let encoded = serde_json::to_value(&status).unwrap();
        assert_eq!(encoded["bgTaskActive"], true);
        assert_eq!(encoded["continuedActive"], true);
        assert_eq!(encoded["remainingSeconds"], 27.5);
        assert_eq!(encoded["expiredCount"], 1);
        assert!(encoded.get("continuedError").is_none());
        assert!(encoded.get("error").is_none());
    }
}
