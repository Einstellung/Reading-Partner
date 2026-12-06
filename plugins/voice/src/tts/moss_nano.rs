//! On-device `MOSS-TTS-Nano` backend (`TtsBackend` + `OnDeviceVoice`), supporting
//! both in-process ONNX Runtime (iOS, behind `moss-nano` feature) and remote
//! streaming over the `:voice` socket (Android via `EngineLink`).

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
#[cfg(feature = "moss-nano")]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

use async_trait::async_trait;
use tokio::sync::mpsc;

use super::backend::{OnDeviceVoice, SpeechRequest, TtsBackend};
use super::error::TtsError;
use super::format::AudioFormat;
use crate::moss_nano::download::Downloader;
use crate::moss_nano::manifest;

pub const DEFAULT_VOICE: &str = "serena";
pub const DEFAULT_SPEED: f32 = crate::moss_nano::DEFAULT_SPEED;
pub const NOT_DOWNLOADED: &str =
    "MOSS-Nano voice is not downloaded yet. Open Settings to configure and download it.";

pub fn model_name() -> String {
    format!("moss-nano-serena@{}", manifest::PACK_VERSION)
}

#[cfg(feature = "moss-nano")]
struct LocalSlot {
    root: PathBuf,
    engine: Mutex<Option<crate::moss_nano::engine::Engine>>,
    loaded: AtomicBool,
    warming: AtomicBool,
}

#[cfg(feature = "moss-nano")]
impl LocalSlot {
    fn load_if_needed(&self) -> Result<(), String> {
        let mut guard = self.engine.lock().unwrap_or_else(|p| p.into_inner());
        if guard.is_none() {
            let cfg = crate::moss_nano::engine::Config {
                threads: 4,
                speed: DEFAULT_SPEED,
                execution: crate::moss_nano::engine::ExecutionMode::Cpu,
                ..Default::default()
            };
            *guard = Some(crate::moss_nano::engine::Engine::load(&self.root, cfg)?);
            self.loaded.store(true, Ordering::Release);
        }
        Ok(())
    }
}

enum Mode {
    #[cfg(feature = "moss-nano")]
    Local(Arc<LocalSlot>),
    Remote {
        root: PathBuf,
        link: Arc<crate::engine_link::EngineLink>,
    },
}

pub struct MossNanoBackend {
    mode: Mode,
    model: String,
}

impl MossNanoBackend {
    #[cfg(feature = "moss-nano")]
    pub fn from_files(root: &Path) -> Self {
        Self {
            mode: Mode::Local(Arc::new(LocalSlot {
                root: root.to_path_buf(),
                engine: Mutex::new(None),
                loaded: AtomicBool::new(false),
                warming: AtomicBool::new(false),
            })),
            model: model_name(),
        }
    }

    pub fn remote(root: &Path, link: Arc<crate::engine_link::EngineLink>) -> Self {
        Self {
            mode: Mode::Remote { root: root.to_path_buf(), link },
            model: model_name(),
        }
    }

    pub fn warm(&self) {
        #[cfg(feature = "moss-nano")]
        if let Mode::Local(slot) = &self.mode {
            if slot.loaded.load(Ordering::Acquire) || slot.warming.swap(true, Ordering::AcqRel) {
                return;
            }
            let bg = Arc::clone(slot);
            let spawned = std::thread::Builder::new().name("moss-nano-warm".into()).spawn(move || {
                let _ = bg.load_if_needed();
                bg.warming.store(false, Ordering::Release);
            });
            if spawned.is_err() {
                slot.warming.store(false, Ordering::Release);
            }
        }
    }
}

#[async_trait]
impl TtsBackend for MossNanoBackend {
    fn id(&self) -> &'static str {
        "moss-nano"
    }

    fn model(&self) -> &str {
        &self.model
    }

    fn format(&self) -> AudioFormat {
        AudioFormat::PCM16_24K_MONO
    }

    fn default_voice(&self) -> &str {
        DEFAULT_VOICE
    }

    fn max_in_flight(&self) -> Option<usize> {
        Some(1)
    }

    async fn synthesize(
        &self,
        request: &SpeechRequest,
        out: mpsc::Sender<Vec<u8>>,
    ) -> Result<(), TtsError> {
        let text = request.text.trim().to_string();
        if text.is_empty() {
            return Ok(());
        }
        if out.is_closed() {
            return Err(TtsError::Cancelled);
        }

        match &self.mode {
            #[cfg(feature = "moss-nano")]
            Mode::Local(slot) => {
                let slot = Arc::clone(slot);
                tokio::task::spawn_blocking(move || {
                    slot.load_if_needed().map_err(TtsError::Engine)?;
                    let mut guard = slot.engine.lock().unwrap_or_else(|p| p.into_inner());
                    let engine = guard
                        .as_mut()
                        .ok_or_else(|| TtsError::Engine("MOSS-Nano engine missing after load".into()))?;
                    let stats = engine
                        .synthesize_streaming(&text, DEFAULT_SPEED, |samples| {
                            if samples.is_empty() {
                                return !out.is_closed();
                            }
                            out.blocking_send(voice_wire::pcm_bytes(samples)).is_ok()
                        })
                        .map_err(TtsError::Engine)?;
                    if stats.cancelled || out.is_closed() {
                        Err(TtsError::Cancelled)
                    } else {
                        Ok(())
                    }
                })
                .await
                .map_err(|e| TtsError::Engine(e.to_string()))?
            }
            Mode::Remote { root, link } => {
                let mut stream = link
                    .synthesize_text_stream("moss-nano", root, &text, DEFAULT_SPEED)
                    .await
                    .map_err(TtsError::Engine)?;
                loop {
                    tokio::select! {
                        biased;
                        _ = out.closed() => {
                            stream.cancel();
                            return Err(TtsError::Cancelled);
                        }
                        item = stream.recv() => {
                            match item {
                                Some(Ok((samples, last))) => {
                                    if !samples.is_empty() {
                                        let bytes = voice_wire::pcm_bytes(&samples);
                                        if out.send(bytes).await.is_err() {
                                            stream.cancel();
                                            return Err(TtsError::Cancelled);
                                        }
                                    }
                                    if last {
                                        return Ok(());
                                    }
                                }
                                Some(Err(e)) => return Err(TtsError::Engine(e)),
                                None => {
                                    return Err(TtsError::Engine(
                                        "MOSS-Nano stream closed unexpectedly.".into(),
                                    ));
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

pub struct MossNanoVoice {
    ready: Box<dyn Fn() -> bool + Send + Sync>,
    build: Box<dyn Fn() -> MossNanoBackend + Send + Sync>,
    backend: OnceLock<Arc<MossNanoBackend>>,
}

impl MossNanoVoice {
    pub fn new(
        ready: Box<dyn Fn() -> bool + Send + Sync>,
        build: Box<dyn Fn() -> MossNanoBackend + Send + Sync>,
    ) -> Self {
        Self { ready, build, backend: OnceLock::new() }
    }

    #[cfg(feature = "moss-nano")]
    pub fn on_disk(models: Arc<Downloader>) -> Self {
        let root = models.root().to_path_buf();
        Self::new(
            Box::new(move || models.is_ready()),
            Box::new(move || MossNanoBackend::from_files(&root)),
        )
    }

    pub fn remote(models: Arc<Downloader>, link: Arc<crate::engine_link::EngineLink>) -> Self {
        let root = models.root().to_path_buf();
        Self::new(
            Box::new(move || models.is_ready()),
            Box::new(move || MossNanoBackend::remote(&root, Arc::clone(&link))),
        )
    }
}

impl OnDeviceVoice for MossNanoVoice {
    fn ready(&self) -> bool {
        self.backend.get().is_some() || (self.ready)()
    }

    fn backend(&self) -> Result<Arc<dyn TtsBackend>, String> {
        let backend = match self.backend.get() {
            Some(backend) => backend,
            None if (self.ready)() => self.backend.get_or_init(|| Arc::new((self.build)())),
            None => return Err(NOT_DOWNLOADED.to_string()),
        };
        backend.warm();
        Ok(backend.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_name_reflects_pack_version() {
        assert_eq!(model_name(), format!("moss-nano-serena@{}", manifest::PACK_VERSION));
    }

    #[test]
    fn voice_refuses_when_files_are_not_ready() {
        let voice = MossNanoVoice::new(
            Box::new(|| false),
            Box::new(|| unreachable!("should not build when not ready")),
        );
        assert!(!voice.ready());
        let err = voice.backend().err().unwrap();
        assert_eq!(err, NOT_DOWNLOADED);
    }
}
