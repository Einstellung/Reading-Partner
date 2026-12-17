// The native half of on-device dictation (docs/15, docs/33). Audio capture,
// echo cancellation and SpeechAnalyzer recognition all live in Swift, under
// ios/; this crate is the bridge and nothing else.
//
// Four commands and one event. `start_dictation` / `stop_dictation` /
// `cancel_dictation` are invoked from the composer's hold-to-talk bar, and
// `release_microphone` when it goes away; the `dictation` event carries
// `{kind:"volatile"|"final",text}`, `{kind:"level",value}` and
// `{kind:"timing",timing}` and reaches the frontend as a plugin listener.

use std::sync::Arc;

use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

pub use models::*;

// Split by target_os rather than by tauri's desktop/mobile cfg: iOS goes to
// Swift, macOS to Swift over C-ABI, Android to its voice process
// (docs/companion/89), and everything else refuses.
#[cfg(target_os = "android")]
mod android;
#[cfg(not(any(target_os = "ios", target_os = "macos")))]
mod fallback;
#[cfg(target_os = "ios")]
mod ios;
#[cfg(target_os = "macos")]
mod macos;

mod commands;
/// The main process's end of the socket to the Android voice process
/// (docs/companion/89). Not behind a cfg: the protocol is tested on Linux.
pub mod engine_link;
mod error;
/// The silent bench's clock and log (docs/platform/560). Debug builds only.
mod harness;
/// The whole pipeline against the real vendor and the real speaker, driven from
/// the bench. Debug builds only, and the one path that runs every stage at once.
#[cfg(debug_assertions)]
mod live;
mod models;
/// One turn of speech, held together across the four `speak_*` commands, and
/// the cues made ahead of need.
mod session;
/// The relay's far end on the phone: `tts::Player` over `Voice::enqueue_speech`.
mod speaker;
/// Speaking (docs/33, M-voice-2). Platform-independent: it compiles and makes
/// real requests on the desktop, which is where it is measured. See the
/// README's "Speaking" for the contract between the two halves.
pub mod tts;
/// On-device Kokoro TTS: download, tokenizer, voices; the engine and bench
/// with the `kokoro` feature.
pub mod kokoro;
/// Text to Kokoro-82M-v1.1-zh phonemes, matching Python misaki 0.9.4 (zh + en).
pub mod kokoro_g2p;
/// On-device MOSS-TTS-Nano: download and manifest; ONNX Runtime engine & bench
/// behind the `moss-nano` feature.
pub mod moss_nano;

pub use error::{Error, Result};
pub use session::SpeechSession;
pub use speaker::{DevicePlayer, DeviceSpeakers, Speakers};

#[cfg(target_os = "android")]
use android::Voice;
#[cfg(not(any(target_os = "ios", target_os = "android", target_os = "macos")))]
use fallback::Voice;
#[cfg(target_os = "ios")]
use ios::Voice;
#[cfg(target_os = "macos")]
use macos::Voice;

/// Extensions to [`tauri::App`], [`tauri::AppHandle`] and [`tauri::Window`] to access the voice APIs.
pub trait VoiceExt<R: Runtime> {
    fn voice(&self) -> &Voice<R>;
}

impl<R: Runtime, T: Manager<R>> crate::VoiceExt<R> for T {
    fn voice(&self) -> &Voice<R> {
        self.state::<Voice<R>>().inner()
    }
}

/// Initializes the plugin.
///
/// The name given here is what makes the invoke prefix `plugin:voice|` and the
/// Swift registration name `voice`; it has to agree with `links` in Cargo.toml,
/// which is what names the ACL namespace, and nothing checks that at compile
/// time.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("voice")
        .invoke_handler(tauri::generate_handler![
            commands::start_dictation,
            commands::stop_dictation,
            commands::cancel_dictation,
            commands::release_microphone,
            commands::set_indicator_probe,
            commands::stop_speaking,
            commands::speech_probe,
            commands::speech_live,
            commands::speech_report,
            commands::speak_begin,
            commands::speak_push,
            commands::speak_push_batch,
            commands::speak_close,
            commands::speak_stop,
            commands::speak_pause,
            commands::speak_resume,
            commands::speak_position,
            commands::set_now_playing,
            commands::prime_speech_cues,
            commands::speak_cue,
            commands::start_conversation,
            commands::stop_conversation,
            commands::set_speech_volume,
            commands::voice_capability,
            commands::register_listener,
            commands::remove_listener,
            commands::harness,
            commands::kokoro_status,
            commands::kokoro_download,
            commands::kokoro_bench,
            commands::tts_engine_status,
            commands::tts_engine_check_update,
            commands::tts_engine_select,
            commands::tts_engine_download,
            commands::moss_nano_bench
        ])
        .setup(|app, api| {
            // In this order: Android's models live where Kotlin says
            // (`noBackupDir`), so the voice comes up first, and the session
            // speaks over the link the voice holds.
            #[cfg(target_os = "android")]
            let (voice, models, moss_models, link) = {
                let voice = android::init(app, api)?;
                let (models, moss_models, link) =
                    (voice.models(), voice.moss_models(), voice.link());
                (voice, models, moss_models, Some(link))
            };
            #[cfg(not(target_os = "android"))]
            let (voice, models, moss_models, link) = {
                #[cfg(target_os = "ios")]
                let voice = ios::init(app, api)?;
                #[cfg(target_os = "macos")]
                let voice = macos::init(app, api)?;
                #[cfg(not(any(target_os = "ios", target_os = "macos")))]
                let voice = fallback::init(app, api)?;
                let base = app.path().app_local_data_dir()?;
                let models = Arc::new(kokoro::download::Downloader::for_host(&base));
                let moss_models = Arc::new(moss_nano::download::Downloader::new(&base));
                (voice, models, moss_models, None::<Arc<engine_link::EngineLink>>)
            };
            app.manage(voice);
            app.manage(kokoro::KokoroModels(models.clone()));
            app.manage(moss_nano::MossNanoModels(moss_models.clone()));

            let (kokoro_voice, moss_voice): (
                Option<Arc<dyn tts::OnDeviceVoice>>,
                Option<Arc<dyn tts::OnDeviceVoice>>,
            ) = match &link {
                Some(link) => (
                    Some(Arc::new(tts::kokoro::KokoroVoice::remote(models.clone(), link.clone()))),
                    Some(Arc::new(tts::moss_nano::MossNanoVoice::remote(
                        moss_models.clone(),
                        link.clone(),
                    ))),
                ),
                None => {
                    let kv: Option<Arc<dyn tts::OnDeviceVoice>> = {
                        #[cfg(feature = "kokoro")]
                        {
                            Some(Arc::new(tts::kokoro::KokoroVoice::on_disk(models.clone())))
                        }
                        #[cfg(not(feature = "kokoro"))]
                        {
                            None
                        }
                    };
                    let mv: Option<Arc<dyn tts::OnDeviceVoice>> = {
                        #[cfg(feature = "moss-nano")]
                        {
                            Some(Arc::new(tts::moss_nano::MossNanoVoice::on_disk(
                                moss_models.clone(),
                            )))
                        }
                        #[cfg(not(feature = "moss-nano"))]
                        {
                            None
                        }
                    };
                    (kv, mv)
                }
            };
            let registry = Arc::new(tts::registry::TtsRegistry::new(
                models.models_dir(),
                models.clone(),
                moss_models.clone(),
                kokoro_voice,
                moss_voice,
            ));
            app.manage(registry.clone());

            let speakers: Arc<dyn Speakers> = match &link {
                Some(link) => Arc::new(speaker::DeviceSpeakers::new(link.clone())),
                None => Arc::new(speaker::DeviceSpeakers::new(app.clone())),
            };
            let session = if registry.has_any() {
                session::SpeechSession::new(None, speakers, tts::RelayConfig::default())
                    .with_on_device(registry)
            } else {
                session::SpeechSession::new(None, speakers, tts::RelayConfig::default())
            };
            app.manage(session);
            Ok(())
        })
        .build()
}
