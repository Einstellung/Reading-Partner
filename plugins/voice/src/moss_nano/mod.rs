//! On-device `MOSS-TTS-Nano` (Epoch 2 Serena, Global Q4-b32 + Local Q8-b32):
//! pinned downloader and manifest helpers compile everywhere; the ONNX engine
//! and device bench live behind the `moss-nano` feature so hosts that never link
//! ONNX Runtime compile without it.

pub mod download;
pub use moss_nano_onnx::manifest;

#[cfg(feature = "moss-nano")]
pub mod bench;
#[cfg(feature = "moss-nano")]
pub use moss_nano_onnx::engine;

/// Managed downloader handle for `MOSS-TTS-Nano`.
pub struct MossNanoModels(pub std::sync::Arc<download::Downloader>);

/// Streaming PCM sample rate (24 kHz mono i16).
pub const SAMPLE_RATE_HZ: u32 = 24_000;

/// Default WSOLA speaking speed requested for natural pacing.
pub const DEFAULT_SPEED: f32 = 0.90;
