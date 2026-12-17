// macOS: bridge commands and events to the Swift voice stack (docs/1021).
// Compiled only when targeting macOS; the Swift static library is built by
// plugins/voice/build.rs and weak-links Speech.framework so macOS < 26 starts
// normally and reports `voice_capability() -> { call: false }`.

use std::collections::HashMap;
use std::ffi::{c_char, CStr, CString};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Once, OnceLock};

use serde::de::DeserializeOwned;
use serde::Serialize;
use tauri::{ipc::Channel, plugin::PluginApi, AppHandle, Runtime};
use tokio::sync::oneshot;

use crate::engine_link::Listeners;
use crate::models::*;
use crate::Error;

type EventCb = extern "C" fn(*const c_char, *const c_char);
type ReplyCb = extern "C" fn(u64, bool, *const c_char);

extern "C" {
    fn rp_voice_set_event_callback(cb: EventCb);
    fn rp_voice_capability() -> bool;
    fn rp_voice_call(req_id: u64, method: *const c_char, args: *const c_char, reply: ReplyCb);
}

static LISTENERS: OnceLock<Arc<Listeners>> = OnceLock::new();
static CALLBACK_INIT: Once = Once::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);
static PENDING: OnceLock<Mutex<HashMap<u64, oneshot::Sender<std::result::Result<String, String>>>>> =
    OnceLock::new();

fn listeners_store() -> Arc<Listeners> {
    LISTENERS.get_or_init(|| Arc::new(Listeners::default())).clone()
}

fn pending_map(
) -> &'static Mutex<HashMap<u64, oneshot::Sender<std::result::Result<String, String>>>> {
    PENDING.get_or_init(|| Mutex::new(HashMap::new()))
}

extern "C" fn event_trampoline(event: *const c_char, json: *const c_char) {
    if event.is_null() || json.is_null() {
        return;
    }
    let Ok(ev) = unsafe { CStr::from_ptr(event) }.to_str() else {
        return;
    };
    let Ok(payload) = unsafe { CStr::from_ptr(json) }.to_str() else {
        return;
    };
    if let Some(listeners) = LISTENERS.get() {
        listeners.emit_json(ev, payload);
    }
}

extern "C" fn reply_trampoline(req_id: u64, ok: bool, payload: *const c_char) {
    let text = if payload.is_null() {
        String::new()
    } else {
        unsafe { CStr::from_ptr(payload) }.to_string_lossy().into_owned()
    };
    let res = if ok { Ok(text) } else { Err(text) };
    if let Some(tx) = pending_map().lock().unwrap().remove(&req_id) {
        let _ = tx.send(res);
    }
}

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> crate::Result<Voice<R>> {
    let listeners = listeners_store();
    CALLBACK_INIT.call_once(|| unsafe {
        rp_voice_set_event_callback(event_trampoline);
    });
    Ok(Voice {
        _app: app.clone(),
        listeners,
    })
}

pub struct Voice<R: Runtime> {
    _app: AppHandle<R>,
    listeners: Arc<Listeners>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SetSpeechVolumeArgs {
    value: f64,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ExcludeFromBackupArgs {
    path: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct EnqueueSpeechArgs {
    utterance: u64,
    index: u32,
    chars: u32,
    last: bool,
    part: u32,
    complete: bool,
    requested_ms: f64,
    first_audio_ms: f64,
    handed_ms: f64,
    sample_rate: u32,
    pcm: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FinishSpeechArgs {
    utterance: u64,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StopSpeakingArgs {
    reason: String,
}

async fn call_swift<T: DeserializeOwned>(method: &str, args: &impl Serialize) -> crate::Result<T> {
    let method_c = CString::new(method)
        .map_err(|e| Error::Speech(format!("Invalid command name: {e}")))?;
    let json = serde_json::to_string(args)
        .map_err(|e| Error::Speech(format!("Failed to encode arguments: {e}")))?;
    let args_c = CString::new(json)
        .map_err(|e| Error::Speech(format!("Invalid argument string: {e}")))?;

    let req_id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel();
    pending_map().lock().unwrap().insert(req_id, tx);

    unsafe {
        rp_voice_call(req_id, method_c.as_ptr(), args_c.as_ptr(), reply_trampoline);
    }

    let raw = rx
        .await
        .map_err(|_| Error::Speech("macOS voice bridge dropped the reply.".into()))?
        .map_err(Error::Speech)?;
    serde_json::from_str(&raw)
        .map_err(|e| Error::Speech(format!("Invalid macOS voice reply for {method}: {e}")))
}

impl<R: Runtime> Voice<R> {
    pub async fn voice_capability(&self) -> VoiceCapability {
        let call = unsafe { rp_voice_capability() };
        VoiceCapability { call }
    }

    pub async fn start_dictation(
        &self,
        locale: Option<String>,
        contextual_strings: Option<Vec<String>>,
        capture_audio: bool,
    ) -> crate::Result<()> {
        call_swift(
            "start_dictation",
            &StartDictationArgs {
                locale,
                contextual_strings,
                capture_audio,
            },
        )
        .await
    }

    pub async fn stop_dictation(&self) -> crate::Result<StopDictation> {
        call_swift("stop_dictation", &()).await
    }

    pub async fn cancel_dictation(&self) -> crate::Result<()> {
        call_swift("cancel_dictation", &()).await
    }

    pub async fn release_microphone(&self) -> crate::Result<()> {
        call_swift("release_microphone", &()).await
    }

    pub async fn start_conversation(
        &self,
        locale: Option<String>,
        contextual_strings: Option<Vec<String>>,
        capture_audio: bool,
        allow_background: bool,
    ) -> crate::Result<()> {
        call_swift(
            "start_conversation",
            &StartConversationArgs {
                locale,
                contextual_strings,
                capture_audio,
                allow_background,
            },
        )
        .await
    }

    pub async fn stop_conversation(&self) -> crate::Result<()> {
        call_swift("stop_conversation", &()).await
    }

    pub async fn set_speech_volume(&self, value: f64) -> crate::Result<()> {
        call_swift("set_speech_volume", &SetSpeechVolumeArgs { value }).await
    }

    pub async fn exclude_from_backup(&self, path: String) -> crate::Result<()> {
        call_swift("exclude_from_backup", &ExcludeFromBackupArgs { path }).await
    }

    pub async fn register_listener(&self, event: String, handler: Channel) -> crate::Result<()> {
        self.listeners.register(event, handler);
        Ok(())
    }

    pub async fn remove_listener(&self, event: String, channel_id: u32) -> crate::Result<()> {
        self.listeners.remove(&event, channel_id);
        Ok(())
    }

    pub async fn set_indicator_probe(&self, _stage: String) -> crate::Result<IndicatorProbe> {
        Err(Error::Unsupported("Not supported on macOS.".to_string()))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn enqueue_speech(
        &self,
        utterance: u64,
        index: u32,
        chars: u32,
        last: bool,
        part: u32,
        complete: bool,
        marks: crate::tts::SentenceMarks,
        sample_rate: u32,
        pcm: Vec<u8>,
    ) -> crate::Result<SpeechEnqueued> {
        use base64::Engine as _;
        call_swift(
            "enqueue_speech",
            &EnqueueSpeechArgs {
                utterance,
                index,
                chars,
                last,
                part,
                complete,
                requested_ms: marks.requested_ms,
                first_audio_ms: marks.first_audio_ms,
                handed_ms: marks.handed_ms,
                sample_rate,
                pcm: base64::engine::general_purpose::STANDARD.encode(pcm),
            },
        )
        .await
    }

    pub async fn finish_speech(&self, utterance: u64) -> crate::Result<()> {
        call_swift("finish_speech", &FinishSpeechArgs { utterance }).await
    }

    pub async fn stop_speaking(&self, reason: String) -> crate::Result<SpeechPosition> {
        call_swift("stop_speaking", &StopSpeakingArgs { reason }).await
    }

    pub async fn pause_speaking(&self, utterance: Option<u64>) -> crate::Result<bool> {
        let reply: PauseResumeReply =
            call_swift("pause_speaking", &PauseResumeArgs { utterance }).await?;
        Ok(reply.ok)
    }

    pub async fn resume_speaking(&self, utterance: Option<u64>) -> crate::Result<bool> {
        let reply: PauseResumeReply =
            call_swift("resume_speaking", &PauseResumeArgs { utterance }).await?;
        Ok(reply.ok)
    }

    pub async fn speech_position(&self) -> crate::Result<SpeechPosition> {
        call_swift("speech_position", &serde_json::json!({})).await
    }

    pub async fn set_now_playing(&self, args: NowPlayingArgs) -> crate::Result<()> {
        call_swift("set_now_playing", &args).await
    }

    pub async fn speech_probe(&self, _args: serde_json::Value) -> crate::Result<SpeechReport> {
        Err(Error::Unsupported("Not supported on macOS.".to_string()))
    }

    pub async fn speech_report(&self) -> crate::Result<SpeechReport> {
        Err(Error::Unsupported("Not supported on macOS.".to_string()))
    }

    pub async fn harness(&self, _args: serde_json::Value) -> crate::Result<serde_json::Value> {
        Err(Error::Unsupported("Not supported on macOS.".to_string()))
    }
}
