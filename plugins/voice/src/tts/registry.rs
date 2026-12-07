//! Pluggable on-device TTS engine registry (`MOSS-TTS-Nano` + `Kokoro`).
//! Persists the user's preferred engine in `<models_dir>/tts-engine.json` and
//! delegates `OnDeviceVoice` calls to the active engine.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

use super::backend::{OnDeviceVoice, TtsBackend};
use crate::kokoro::download::{Downloader as KokoroDownloader, ModelStatus as KokoroModelStatus};
use crate::kokoro::manifest::Variant as KokoroVariant;
use crate::moss_nano::download::{Downloader as MossNanoDownloader, MossNanoStatus};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TtsEngineId {
    MossNano,
    Kokoro,
}

impl TtsEngineId {
    pub fn as_str(self) -> &'static str {
        match self {
            TtsEngineId::MossNano => "moss-nano",
            TtsEngineId::Kokoro => "kokoro",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            TtsEngineId::MossNano => "MOSS-TTS-Nano (Serena · 0.90x)",
            TtsEngineId::Kokoro => "Kokoro-82M-v1.1-zh",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsEngineEntry {
    pub id: TtsEngineId,
    pub label: &'static str,
    pub supported: bool,
    pub configured: bool,
    pub ready: bool,
    pub downloading: bool,
    pub have_bytes: u64,
    pub total_bytes: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsEnginesStatus {
    pub active: TtsEngineId,
    pub selected: Option<TtsEngineId>,
    pub latest_ready: bool,
    pub using_legacy: bool,
    pub update_available: bool,
    pub update_bytes: u64,
    pub listen_ready: bool,
    pub listen_have_bytes: u64,
    pub listen_total_bytes: u64,
    pub engines: Vec<TtsEngineEntry>,
    pub moss_nano: MossNanoStatus,
    pub kokoro: KokoroModelStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedPref {
    engine: TtsEngineId,
}

pub struct TtsRegistry {
    prefs_path: PathBuf,
    kokoro_models: Arc<KokoroDownloader>,
    moss_models: Arc<MossNanoDownloader>,
    kokoro_voice: Option<Arc<dyn OnDeviceVoice>>,
    moss_voice: Option<Arc<dyn OnDeviceVoice>>,
    selected: Mutex<Option<TtsEngineId>>,
}

impl TtsRegistry {
    pub fn new(
        models_dir: &Path,
        kokoro_models: Arc<KokoroDownloader>,
        moss_models: Arc<MossNanoDownloader>,
        kokoro_voice: Option<Arc<dyn OnDeviceVoice>>,
        moss_voice: Option<Arc<dyn OnDeviceVoice>>,
    ) -> Self {
        let prefs_path = models_dir.join("tts-engine.json");
        let selected = fs::read(&prefs_path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<PersistedPref>(&bytes).ok())
            .map(|p| p.engine);
        Self {
            prefs_path,
            kokoro_models,
            moss_models,
            kokoro_voice,
            moss_voice,
            selected: Mutex::new(selected),
        }
    }

    pub fn has_any(&self) -> bool {
        self.moss_voice.is_some() || self.kokoro_voice.is_some()
    }

    fn voice_for(&self, id: TtsEngineId) -> Option<&Arc<dyn OnDeviceVoice>> {
        match id {
            TtsEngineId::MossNano => self.moss_voice.as_ref(),
            TtsEngineId::Kokoro => self.kokoro_voice.as_ref(),
        }
    }

    pub fn active_engine(&self) -> TtsEngineId {
        let selected = *self.selected.lock().unwrap();
        if let Some(id) = selected {
            if self.voice_for(id).is_some() {
                return id;
            }
        }
        if self.moss_voice.as_ref().is_some_and(|v| v.ready()) {
            return TtsEngineId::MossNano;
        }
        if self.kokoro_voice.as_ref().is_some_and(|v| v.ready()) {
            return TtsEngineId::Kokoro;
        }
        if self.moss_voice.is_some() {
            TtsEngineId::MossNano
        } else {
            TtsEngineId::Kokoro
        }
    }

    pub fn select(&self, engine: TtsEngineId) -> std::result::Result<TtsEnginesStatus, String> {
        if self.voice_for(engine).is_none() {
            return Err(format!("TTS engine '{}' is not available on this host.", engine.as_str()));
        }
        if let Some(dir) = self.prefs_path.parent() {
            fs::create_dir_all(dir).map_err(|e| format!("Saving TTS preference: {e}"))?;
        }
        let json = serde_json::to_vec_pretty(&PersistedPref { engine })
            .map_err(|e| format!("Encoding TTS preference: {e}"))?;
        fs::write(&self.prefs_path, json).map_err(|e| format!("Saving TTS preference: {e}"))?;
        *self.selected.lock().unwrap() = Some(engine);
        Ok(self.status())
    }

    pub fn status(&self) -> TtsEnginesStatus {
        let moss_status = self.moss_models.status();
        let kokoro_status = self.kokoro_models.status();
        let active = self.active_engine();
        let selected = *self.selected.lock().unwrap();
        let kokoro_ready = kokoro_status.ready.contains(&KokoroVariant::Fp32);
        let latest_ready = moss_status.ready;
        let using_legacy = !latest_ready && kokoro_ready;
        let update_available = if moss_status.ready {
            moss_status.update_available
        } else {
            using_legacy
        };
        let update_bytes = if moss_status.ready {
            moss_status.update_bytes
        } else if using_legacy {
            moss_status.total_bytes
        } else {
            0
        };
        let listen_have_bytes: u64 = kokoro_status.listen.iter().map(|f| f.have).sum();
        let listen_total_bytes: u64 = kokoro_status.listen.iter().map(|f| f.size).sum();

        let kokoro_have: u64 = kokoro_status
            .files
            .iter()
            .filter(|f| {
                f.path == KokoroVariant::Fp32.file().path || f.path.starts_with("voices/")
            })
            .map(|f| f.have)
            .sum();
        let kokoro_total: u64 = kokoro_status
            .files
            .iter()
            .filter(|f| {
                f.path == KokoroVariant::Fp32.file().path || f.path.starts_with("voices/")
            })
            .map(|f| f.size)
            .sum();

        let engines = vec![
            TtsEngineEntry {
                id: TtsEngineId::MossNano,
                label: TtsEngineId::MossNano.label(),
                supported: self.moss_voice.is_some(),
                configured: moss_status.configured,
                ready: moss_status.ready,
                downloading: moss_status.running || (!kokoro_status.listen_ready && kokoro_status.running),
                have_bytes: moss_status.have_bytes,
                total_bytes: moss_status.total_bytes,
                error: moss_status.error.clone(),
            },
            TtsEngineEntry {
                id: TtsEngineId::Kokoro,
                label: TtsEngineId::Kokoro.label(),
                supported: self.kokoro_voice.is_some(),
                configured: true,
                ready: kokoro_ready,
                downloading: kokoro_status.running,
                have_bytes: kokoro_have,
                total_bytes: kokoro_total,
                error: kokoro_status.error.clone(),
            },
        ];

        TtsEnginesStatus {
            active,
            selected,
            latest_ready,
            using_legacy,
            update_available,
            update_bytes,
            listen_ready: kokoro_status.listen_ready,
            listen_have_bytes,
            listen_total_bytes,
            engines,
            moss_nano: moss_status,
            kokoro: kokoro_status,
        }
    }
}

impl OnDeviceVoice for TtsRegistry {
    fn ready(&self) -> bool {
        self.voice_for(self.active_engine()).is_some_and(|v| v.ready())
    }

    fn backend(&self) -> std::result::Result<Arc<dyn TtsBackend>, String> {
        let id = self.active_engine();
        let voice = self
            .voice_for(id)
            .ok_or_else(|| "There is no voice to speak with on this device.".to_string())?;
        voice.backend()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tts::AudioFormat;
    use tokio::sync::mpsc;

    struct DummyBackend(&'static str);

    #[async_trait::async_trait]
    impl TtsBackend for DummyBackend {
        fn id(&self) -> &'static str {
            self.0
        }
        fn model(&self) -> &str {
            "dummy"
        }
        fn format(&self) -> AudioFormat {
            AudioFormat::PCM16_24K_MONO
        }
        fn default_voice(&self) -> &str {
            "default"
        }
        async fn synthesize(
            &self,
            _: &crate::tts::SpeechRequest,
            _: mpsc::Sender<Vec<u8>>,
        ) -> Result<(), crate::tts::TtsError> {
            Ok(())
        }
    }

    struct DummyVoice {
        id: &'static str,
        ready: bool,
    }

    impl OnDeviceVoice for DummyVoice {
        fn ready(&self) -> bool {
            self.ready
        }
        fn backend(&self) -> Result<Arc<dyn TtsBackend>, String> {
            if self.ready {
                Ok(Arc::new(DummyBackend(self.id)))
            } else {
                Err(format!("{} missing", self.id))
            }
        }
    }

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("tts-reg-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn registry_prefers_moss_nano_when_ready_and_persists_selection() {
        let dir = scratch("persist");
        let k_dl = Arc::new(KokoroDownloader::at(&dir, Vec::new()));
        let m_dl = Arc::new(MossNanoDownloader::at(&dir));

        let reg = TtsRegistry::new(
            &dir,
            Arc::clone(&k_dl),
            Arc::clone(&m_dl),
            Some(Arc::new(DummyVoice { id: "kokoro", ready: true })),
            Some(Arc::new(DummyVoice { id: "moss-nano", ready: false })),
        );
        // Kokoro is ready while MOSS-Nano is not yet downloaded: active defaults to Kokoro.
        assert_eq!(reg.active_engine(), TtsEngineId::Kokoro);
        assert_eq!(reg.backend().unwrap().id(), "kokoro");

        // User explicitly selects MOSS-Nano and preference persists across reload.
        let status = reg.select(TtsEngineId::MossNano).unwrap();
        assert_eq!(status.active, TtsEngineId::MossNano);
        assert_eq!(status.selected, Some(TtsEngineId::MossNano));

        let reg2 = TtsRegistry::new(
            &dir,
            k_dl,
            m_dl,
            Some(Arc::new(DummyVoice { id: "kokoro", ready: true })),
            Some(Arc::new(DummyVoice { id: "moss-nano", ready: true })),
        );
        assert_eq!(reg2.active_engine(), TtsEngineId::MossNano);
        assert_eq!(reg2.backend().unwrap().id(), "moss-nano");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn registry_rejects_unsupported_engine_selection() {
        let dir = scratch("unsup");
        let k_dl = Arc::new(KokoroDownloader::at(&dir, Vec::new()));
        let m_dl = Arc::new(MossNanoDownloader::at(&dir));
        let reg = TtsRegistry::new(
            &dir,
            k_dl,
            m_dl,
            Some(Arc::new(DummyVoice { id: "kokoro", ready: true })),
            None,
        );
        assert!(reg.select(TtsEngineId::MossNano).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
