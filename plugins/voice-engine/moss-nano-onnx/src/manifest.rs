//! Pinned model pack for on-device MOSS-TTS-Nano (Epoch 2 Serena, Global Q4-b32 + Local Q8-b32)
//! paired with the official streaming decoder-only `MOSS-Audio-Tokenizer-Nano-ONNX`.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Subdirectory under local app data (`voice-models/moss-nano-serena/<revision>/`).
pub const DIR: &str = "voice-models/moss-nano-serena";

/// Official decoder-only codec repository and pinned commit hash.
pub const CODEC_REPO: &str = "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX";
pub const CODEC_REVISION: &str = "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae";

/// Default public Hugging Face repository hosting the fine-tuned TTS graphs.
/// Can be overridden at runtime via `<models_dir>/moss-nano-serena/source.json`
/// or `MOSS_NANO_HF_HOST` / `MOSS_NANO_TTS_REPO` / `MOSS_NANO_TTS_REVISION` env vars.
pub const DEFAULT_HF_HOST: &str = "https://huggingface.co";
pub const FALLBACK_HF_HOST: &str = "https://hf-mirror.com";
pub const DEFAULT_TTS_REPO: &str = "xinyuan-h/lumen-moss-nano-serena";
/// Former names of `DEFAULT_TTS_REPO`. The content did not change when the repo moved, so a pack
/// installed or a source stored under one of these names counts as the default repo.
pub const LEGACY_TTS_REPOS: &[&str] = &["Hu-Lu/lumen-moss-nano-serena"];
pub const DEFAULT_TTS_REVISION: &str = "d033e313890848c6787daee2b3816a567db30761";
pub const PACK_VERSION: &str = "ep2-q4q8-v1";

/// Maps a former name of the default repo to `DEFAULT_TTS_REPO`; any other name is returned as is.
pub fn canonical_repo(repo: &str) -> &str {
    if LEGACY_TTS_REPOS.contains(&repo) {
        DEFAULT_TTS_REPO
    } else {
        repo
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileSource {
    Tts,
    Codec,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelFile {
    pub path: &'static str,
    pub size: u64,
    pub sha256: &'static str,
    pub source: FileSource,
}

/// Complete 10-file zero-reference ONNX bundle (362,420,402 bytes = 345.63 MiB).
pub const FILES: [ModelFile; 10] = [
    ModelFile {
        path: "moss_tts_prefill.onnx",
        size: 295_337,
        sha256: "b0d3747d036ac793bb32b71600ba0c9802ce037299adfc688cfd786d333a7442",
        source: FileSource::Tts,
    },
    ModelFile {
        path: "moss_tts_decode_step.onnx",
        size: 303_515,
        sha256: "39228ccc0b2dc82718aae3a24bb4de281e89b8e2b11448f9694fa6832d940d37",
        source: FileSource::Tts,
    },
    ModelFile {
        path: "moss_tts_global_shared.data",
        size: 154_159_104,
        sha256: "82ac3458a9517cb59035bf47cdf6deaeff491af0fb0fad7b23ea4cccad24e804",
        source: FileSource::Tts,
    },
    ModelFile {
        path: "moss_tts_local_fixed_sampled_frame.onnx",
        size: 476_936,
        sha256: "a1b681513b6d93a5531a1b54335e30a32ac967ff4f4ae37a408a1bf1b21e57bc",
        source: FileSource::Tts,
    },
    ModelFile {
        path: "moss_tts_local_shared.data",
        size: 162_143_232,
        sha256: "230dba73603d8e3daf3d6429735e3d78c91ae20a0a77f6b6aff9d5dc734795e0",
        source: FileSource::Tts,
    },
    ModelFile {
        path: "tts_browser_onnx_meta.json",
        size: 4_033,
        sha256: "bbc364cd03d27433f1291b4d0af6563a09393ef460643a582cb485be5aa732ef",
        source: FileSource::Tts,
    },
    ModelFile {
        path: "tokenizer.model",
        size: 470_897,
        sha256: "c353ee1479b536bf414c1b247f5542b6607fb8ae91320e5af1781fee200fddff",
        source: FileSource::Tts,
    },
    ModelFile {
        path: "moss_audio_tokenizer_decode_step.onnx",
        size: 351_400,
        sha256: "9527c86a29e1837edec1f74db57d5eeaadb3a715af3382703566460afed25855",
        source: FileSource::Codec,
    },
    ModelFile {
        path: "moss_audio_tokenizer_decode_shared.data",
        size: 44_198_912,
        sha256: "e69d52e0f4e84ca27850557ee54face46632d3a5a16c89bd246c7c408466dcad",
        source: FileSource::Codec,
    },
    ModelFile {
        path: "codec_browser_onnx_meta.json",
        size: 17_036,
        sha256: "3e291c883bb7d11ff2fe8e964e3e495519760358859f35c951254c7741592731",
        source: FileSource::Codec,
    },
];

pub const TOTAL_BYTES: u64 = 362_420_402;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelSource {
    pub hf_host: String,
    pub tts_repo: String,
    pub tts_revision: String,
}

impl Default for ModelSource {
    fn default() -> Self {
        Self {
            hf_host: DEFAULT_HF_HOST.to_string(),
            tts_repo: DEFAULT_TTS_REPO.to_string(),
            tts_revision: DEFAULT_TTS_REVISION.to_string(),
        }
    }
}

impl ModelSource {
    /// Load source overrides from `<pack_base_dir>/source.json` and env vars.
    pub fn load_or_default(pack_base_dir: &Path) -> Self {
        let mut src = fs::read(pack_base_dir.join("source.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<ModelSource>(&bytes).ok())
            .unwrap_or_default();
        src.tts_repo = canonical_repo(&src.tts_repo).to_string();
        if let Ok(v) = std::env::var("MOSS_NANO_HF_HOST") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                src.hf_host = trimmed.trim_end_matches('/').to_string();
            }
        }
        if let Ok(v) = std::env::var("MOSS_NANO_TTS_REPO") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                src.tts_repo = trimmed.to_string();
            }
        }
        if let Ok(v) = std::env::var("MOSS_NANO_TTS_REVISION") {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                src.tts_revision = trimmed.to_string();
            }
        }
        src
    }
}

pub fn all_files() -> &'static [ModelFile] {
    &FILES
}

pub fn hf_hosts_for(source: &ModelSource) -> Vec<String> {
    let primary = source.hf_host.trim_end_matches('/');
    if primary == DEFAULT_HF_HOST {
        vec![DEFAULT_HF_HOST.to_string(), FALLBACK_HF_HOST.to_string()]
    } else {
        vec![primary.to_string()]
    }
}

pub fn url_for_host(file: &ModelFile, source: &ModelSource, host: &str) -> String {
    let host = host.trim_end_matches('/');
    match file.source {
        FileSource::Tts => format!("{host}/{}/resolve/{}/{}", source.tts_repo, source.tts_revision, file.path),
        FileSource::Codec => format!("{host}/{CODEC_REPO}/resolve/{CODEC_REVISION}/{}", file.path),
    }
}

pub fn urls_for(file: &ModelFile, source: &ModelSource) -> Vec<String> {
    hf_hosts_for(source)
        .into_iter()
        .map(|host| url_for_host(file, source, &host))
        .collect()
}

pub fn url_for(file: &ModelFile, source: &ModelSource) -> String {
    url_for_host(file, source, &source.hf_host)
}

pub fn pack_dir(models_root: &Path) -> PathBuf {
    let rel = DIR.strip_prefix("voice-models/").unwrap_or(DIR);
    models_root.join(rel).join(PACK_VERSION)
}

pub fn is_ready(root: &Path) -> bool {
    FILES.iter().all(|f| {
        fs::metadata(root.join(f.path))
            .map(|m| m.is_file() && m.len() == f.size)
            .unwrap_or(false)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_match_total_size_and_valid_hashes() {
        let sum: u64 = FILES.iter().map(|f| f.size).sum();
        assert_eq!(sum, TOTAL_BYTES);
        for f in FILES {
            assert_eq!(f.sha256.len(), 64, "{}", f.path);
            assert!(f.sha256.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
        }
    }

    #[test]
    fn urls_use_configured_source_and_pinned_codec() {
        let src = ModelSource {
            hf_host: "https://hf-mirror.com/".into(),
            tts_repo: "alice/serena-moss".into(),
            tts_revision: "abc123".into(),
        };
        assert_eq!(
            url_for(&FILES[0], &src),
            "https://hf-mirror.com/alice/serena-moss/resolve/abc123/moss_tts_prefill.onnx"
        );
        assert_eq!(
            url_for(&FILES[7], &src),
            "https://hf-mirror.com/OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX/resolve/ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae/moss_audio_tokenizer_decode_step.onnx"
        );
    }

    #[test]
    fn hf_hosts_for_adds_mirror_only_for_default_host() {
        assert_eq!(
            hf_hosts_for(&ModelSource::default()),
            vec![DEFAULT_HF_HOST.to_string(), FALLBACK_HF_HOST.to_string()]
        );
        let trailing = ModelSource {
            hf_host: "https://huggingface.co/".into(),
            ..ModelSource::default()
        };
        assert_eq!(
            hf_hosts_for(&trailing),
            vec![DEFAULT_HF_HOST.to_string(), FALLBACK_HF_HOST.to_string()]
        );
        let mirror = ModelSource {
            hf_host: "https://hf-mirror.com/".into(),
            ..ModelSource::default()
        };
        assert_eq!(hf_hosts_for(&mirror), vec!["https://hf-mirror.com".to_string()]);
        let local = ModelSource {
            hf_host: "http://127.0.0.1:8080".into(),
            ..ModelSource::default()
        };
        assert_eq!(hf_hosts_for(&local), vec!["http://127.0.0.1:8080".to_string()]);
    }

    #[test]
    fn urls_for_includes_primary_and_mirror_for_tts_and_codec() {
        let src = ModelSource::default();
        assert_eq!(
            urls_for(&FILES[0], &src),
            vec![
                format!("{DEFAULT_HF_HOST}/{DEFAULT_TTS_REPO}/resolve/{DEFAULT_TTS_REVISION}/moss_tts_prefill.onnx"),
                format!("{FALLBACK_HF_HOST}/{DEFAULT_TTS_REPO}/resolve/{DEFAULT_TTS_REVISION}/moss_tts_prefill.onnx"),
            ]
        );
        assert_eq!(
            urls_for(&FILES[7], &src),
            vec![
                format!("{DEFAULT_HF_HOST}/{CODEC_REPO}/resolve/{CODEC_REVISION}/moss_audio_tokenizer_decode_step.onnx"),
                format!("{FALLBACK_HF_HOST}/{CODEC_REPO}/resolve/{CODEC_REVISION}/moss_audio_tokenizer_decode_step.onnx"),
            ]
        );
    }
}
