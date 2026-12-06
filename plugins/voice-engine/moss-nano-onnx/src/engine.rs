//! Pure-Rust ONNX Runtime streaming synthesis engine for `MOSS-TTS-Nano`.
//!
//! Runs the 4 minimal ONNX sessions (`prefill`, `decode_step`, `local_fixed_sampled_frame`,
//! and streaming `codec_decode_step`), downsamples 48 kHz stereo -> 24 kHz mono, and applies
//! streaming WSOLA (`DEFAULT_SPEED = 0.90`) before emitting `i16` PCM chunks.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use ort::session::builder::GraphOptimizationLevel;
use ort::session::{Session, SessionInputValue};
use ort::value::{DynValue, Tensor};
use serde::Deserialize;

use crate::tokenizer::{PromptTokens, SpTokenizer};
use crate::wsola::{Downsampler48To24, StreamingWsola};

pub const DEFAULT_SPEED: f32 = 0.90;
pub const SAMPLE_RATE_HZ: u32 = 24_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExecutionMode {
    Cpu,
    /// Optional Apple Silicon Neural Engine acceleration (explicitly `CPUAndNeuralEngine`,
    /// never GPU — iOS revokes GPU access when the screen locks during background audio).
    #[cfg(feature = "coreml")]
    AppleCoreMlCodecNn,
    #[cfg(feature = "coreml")]
    AppleCoreMlCodecMlProgram,
    #[cfg(feature = "coreml")]
    AppleCoreMlLocalAndCodec,
    #[cfg(feature = "coreml")]
    AppleCoreMlAll,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub threads: usize,
    pub speed: f32,
    pub chunk_frames: usize,
    pub max_frames: usize,
    pub seed: u64,
    pub execution: ExecutionMode,
    pub coreml_cache_dir: Option<PathBuf>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            threads: 4,
            speed: DEFAULT_SPEED,
            chunk_frames: 4,
            max_frames: 500,
            seed: 42,
            execution: ExecutionMode::Cpu,
            coreml_cache_dir: None,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct SynthStats {
    pub frames: usize,
    pub prefill_ms: f64,
    pub ttfa_ms: f64,
    pub ar_ms: f64,
    pub codec_ms: f64,
    pub total_ms: f64,
    pub out_samples: usize,
    pub cancelled: bool,
}

#[derive(Debug, Deserialize)]
struct TtsMeta {
    files: TtsFiles,
    model_config: TtsModelConfig,
    onnx: TtsOnnxMeta,
}

#[derive(Debug, Deserialize)]
struct TtsFiles {
    prefill: String,
    decode_step: String,
    local_fixed_sampled_frame: String,
}

#[derive(Debug, Deserialize)]
struct TtsModelConfig {
    n_vq: usize,
    hidden_size: usize,
    audio_codebook_sizes: Vec<usize>,
    audio_pad_token_id: i32,
    im_start_token_id: i32,
    im_end_token_id: i32,
    audio_start_token_id: i32,
    audio_assistant_slot_token_id: i32,
}

#[derive(Debug, Deserialize)]
struct TtsOnnxMeta {
    prefill_output_names: Vec<String>,
    decode_input_names: Vec<String>,
    decode_output_names: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct CodecMeta {
    files: CodecFiles,
    codec_config: CodecConfig,
    streaming_decode: StreamingDecodeMeta,
}

#[derive(Debug, Deserialize)]
struct CodecFiles {
    decode_step: String,
}

#[derive(Debug, Deserialize)]
struct CodecConfig {
    num_quantizers: usize,
}

#[derive(Debug, Deserialize)]
struct StreamingDecodeMeta {
    transformer_offsets: Vec<TransformerOffsetSpec>,
    attention_caches: Vec<AttentionCacheSpec>,
}

#[derive(Debug, Deserialize)]
struct TransformerOffsetSpec {
    input_name: String,
    output_name: String,
    shape: Vec<usize>,
}

#[derive(Debug, Deserialize)]
struct AttentionCacheSpec {
    offset_input_name: String,
    offset_output_name: String,
    cached_keys_input_name: String,
    cached_keys_output_name: String,
    cached_values_input_name: String,
    cached_values_output_name: String,
    cached_positions_input_name: String,
    cached_positions_output_name: String,
    offset_shape: Vec<usize>,
    cache_shape: Vec<usize>,
    positions_shape: Vec<usize>,
}

struct XorShift64 {
    state: u64,
}

impl XorShift64 {
    fn new(seed: u64) -> Self {
        Self {
            state: if seed == 0 { 0x9E37_79B9_7F4A_7C15 } else { seed },
        }
    }

    fn next_f32(&mut self) -> f32 {
        let mut x = self.state;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.state = x;
        // Map top 24 bits into [0.0, 0.99999994] matching uniform sampler range.
        let v = ((x >> 40) as f32) / ((1u32 << 24) as f32);
        v.clamp(0.0, 0.999_999_94)
    }
}

struct CodecStreamState {
    feeds: HashMap<String, DynValue>,
}

impl CodecStreamState {
    fn new(meta: &StreamingDecodeMeta) -> Result<Self, String> {
        let mut s = Self {
            feeds: HashMap::new(),
        };
        s.reset(meta)?;
        Ok(s)
    }

    fn reset(&mut self, meta: &StreamingDecodeMeta) -> Result<(), String> {
        self.feeds.clear();
        for t in &meta.transformer_offsets {
            let len: usize = t.shape.iter().product();
            let v: DynValue = Tensor::from_array((t.shape.clone(), vec![0i32; len]))
                .map_err(err)?
                .into();
            self.feeds.insert(t.input_name.clone(), v);
        }
        for a in &meta.attention_caches {
            let off_len: usize = a.offset_shape.iter().product();
            let kv_len: usize = a.cache_shape.iter().product();
            let pos_len: usize = a.positions_shape.iter().product();
            self.feeds.insert(
                a.offset_input_name.clone(),
                Tensor::from_array((a.offset_shape.clone(), vec![0i32; off_len]))
                    .map_err(err)?
                    .into(),
            );
            self.feeds.insert(
                a.cached_keys_input_name.clone(),
                Tensor::from_array((a.cache_shape.clone(), vec![0.0_f32; kv_len]))
                    .map_err(err)?
                    .into(),
            );
            self.feeds.insert(
                a.cached_values_input_name.clone(),
                Tensor::from_array((a.cache_shape.clone(), vec![0.0_f32; kv_len]))
                    .map_err(err)?
                    .into(),
            );
            self.feeds.insert(
                a.cached_positions_input_name.clone(),
                Tensor::from_array((a.positions_shape.clone(), vec![-1_i32; pos_len]))
                    .map_err(err)?
                    .into(),
            );
        }
        Ok(())
    }
}

pub struct Engine {
    prefill: Session,
    decode: Session,
    local: Session,
    codec: Session,
    tts_meta: TtsMeta,
    codec_meta: CodecMeta,
    tokenizer: SpTokenizer,
    prompt_cfg: PromptTokens,
    config: Config,
    pub load_ms: f64,
}

fn err(e: impl std::fmt::Display) -> String {
    format!("MOSS-Nano: {e}")
}

#[cfg(feature = "coreml")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CoreMlTarget {
    CpuOnly,
    NeuralNetwork,
    MlProgram,
}

#[cfg(not(feature = "coreml"))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CoreMlTarget {
    CpuOnly,
}

fn session_coreml_target(execution: ExecutionMode, session_role: &str) -> CoreMlTarget {
    #[cfg(not(feature = "coreml"))]
    let _ = (execution, session_role);
    #[cfg(feature = "coreml")]
    match execution {
        ExecutionMode::Cpu => CoreMlTarget::CpuOnly,
        ExecutionMode::AppleCoreMlCodecNn => {
            if session_role == "codec" {
                CoreMlTarget::NeuralNetwork
            } else {
                CoreMlTarget::CpuOnly
            }
        }
        ExecutionMode::AppleCoreMlCodecMlProgram => {
            if session_role == "codec" {
                CoreMlTarget::MlProgram
            } else {
                CoreMlTarget::CpuOnly
            }
        }
        ExecutionMode::AppleCoreMlLocalAndCodec => {
            if matches!(session_role, "codec" | "local") {
                CoreMlTarget::MlProgram
            } else {
                CoreMlTarget::CpuOnly
            }
        }
        ExecutionMode::AppleCoreMlAll => CoreMlTarget::MlProgram,
    }
    #[cfg(not(feature = "coreml"))]
    CoreMlTarget::CpuOnly
}

fn build_session(
    model_path: &Path,
    threads: usize,
    target: CoreMlTarget,
    memory_pattern: bool,
    cache_subdir: Option<&Path>,
) -> Result<Session, String> {
    let mut builder = Session::builder()
        .map_err(err)?
        .with_optimization_level(GraphOptimizationLevel::Level3)
        .map_err(err)?
        .with_memory_pattern(memory_pattern)
        .map_err(err)?
        .with_intra_threads(threads.max(1))
        .map_err(err)?
        .with_inter_threads(1)
        .map_err(err)?;

    #[cfg(feature = "coreml")]
    if target != CoreMlTarget::CpuOnly {
        let fmt = match target {
            CoreMlTarget::NeuralNetwork => ort::ep::coreml::ModelFormat::NeuralNetwork,
            CoreMlTarget::MlProgram => ort::ep::coreml::ModelFormat::MLProgram,
            CoreMlTarget::CpuOnly => unreachable!(),
        };
        let mut ep = ort::ep::CoreML::default()
            .with_compute_units(ort::ep::coreml::ComputeUnits::CPUAndNeuralEngine)
            .with_model_format(fmt)
            .with_subgraphs(false);
        if let Some(dir) = cache_subdir {
            fs::create_dir_all(dir).map_err(err)?;
            ep = ep.with_model_cache_dir(dir.display().to_string());
        }
        builder = builder.with_execution_providers([ep.build()]).map_err(err)?;
    }
    #[cfg(not(feature = "coreml"))]
    let _ = (target, cache_subdir);

    builder.commit_from_file(model_path).map_err(err)
}

impl Engine {
    pub fn load(root: &Path, config: Config) -> Result<Self, String> {
        let t0 = Instant::now();
        let tts_meta: TtsMeta = serde_json::from_slice(
            &fs::read(root.join("tts_browser_onnx_meta.json")).map_err(err)?,
        )
        .map_err(err)?;
        let codec_meta: CodecMeta = serde_json::from_slice(
            &fs::read(root.join("codec_browser_onnx_meta.json")).map_err(err)?,
        )
        .map_err(err)?;
        let tokenizer = SpTokenizer::from_file(&root.join("tokenizer.model"))?;

        let threads = config.threads.max(1);
        let cache_for = |role: &str| config.coreml_cache_dir.as_ref().map(|d| d.join(role));
        let prefill_cache = cache_for("prefill");
        let decode_cache = cache_for("decode");
        let local_cache = cache_for("local");
        let codec_cache = cache_for("codec");

        // Disable memory pattern planner on dynamic KV-cache sessions so ORT does
        // not retain grow-only arena blocks per sequence length step.
        let prefill = build_session(
            &root.join(&tts_meta.files.prefill),
            threads,
            session_coreml_target(config.execution, "prefill"),
            false,
            prefill_cache.as_deref(),
        )?;
        let decode = build_session(
            &root.join(&tts_meta.files.decode_step),
            threads,
            session_coreml_target(config.execution, "decode"),
            false,
            decode_cache.as_deref(),
        )?;
        let local = build_session(
            &root.join(&tts_meta.files.local_fixed_sampled_frame),
            threads,
            session_coreml_target(config.execution, "local"),
            true,
            local_cache.as_deref(),
        )?;
        let codec = build_session(
            &root.join(&codec_meta.files.decode_step),
            threads,
            session_coreml_target(config.execution, "codec"),
            true,
            codec_cache.as_deref(),
        )?;

        let prompt_cfg = PromptTokens {
            im_start_token_id: tts_meta.model_config.im_start_token_id,
            im_end_token_id: tts_meta.model_config.im_end_token_id,
            audio_start_token_id: tts_meta.model_config.audio_start_token_id,
            audio_pad_token_id: tts_meta.model_config.audio_pad_token_id,
            audio_assistant_slot_token_id: tts_meta.model_config.audio_assistant_slot_token_id,
            n_vq: tts_meta.model_config.n_vq,
        };

        Ok(Self {
            prefill,
            decode,
            local,
            codec,
            tts_meta,
            codec_meta,
            tokenizer,
            prompt_cfg,
            config,
            load_ms: t0.elapsed().as_secs_f64() * 1000.0,
        })
    }

    pub fn config(&self) -> &Config {
        &self.config
    }

    /// Synthesize `text` into 24 kHz mono PCM16 chunks, streaming through `codec_decode_step`,
    /// `Downsampler48To24`, and `StreamingWsola` at `speed`.
    /// Returning `false` from `on_chunk` cancels generation immediately (barge-in).
    pub fn synthesize_streaming<F>(
        &mut self,
        text: &str,
        speed: f32,
        mut on_chunk: F,
    ) -> Result<SynthStats, String>
    where
        F: FnMut(&[i16]) -> bool,
    {
        let t_total = Instant::now();
        let mut stats = SynthStats::default();
        let n_vq = self.tts_meta.model_config.n_vq;
        let hidden_size = self.tts_meta.model_config.hidden_size;
        let codebook_size = self
            .tts_meta
            .model_config
            .audio_codebook_sizes
            .first()
            .copied()
            .unwrap_or(1024);
        let audio_pad = self.tts_meta.model_config.audio_pad_token_id;
        let assist_slot = self.tts_meta.model_config.audio_assistant_slot_token_id;
        let chunk_frames = self.config.chunk_frames.max(1);

        let (rows, seq_len) = self.tokenizer.build_zero_ref_input_rows(text, &self.prompt_cfg);
        let mask = vec![1_i32; seq_len];

        let mut rng = XorShift64::new(self.config.seed);
        let mut codec_state = CodecStreamState::new(&self.codec_meta.streaming_decode)?;
        let mut downsampler = Downsampler48To24::new();
        let mut wsola = StreamingWsola::new(speed);

        let t_pre = Instant::now();
        let mut p_outs = self
            .prefill
            .run(ort::inputs! {
                "input_ids" => Tensor::from_array(([1usize, seq_len, n_vq + 1], rows)).map_err(err)?,
                "attention_mask" => Tensor::from_array(([1usize, seq_len], mask)).map_err(err)?,
            })
            .map_err(err)?;

        let mut global_hidden = extract_last_hidden(&p_outs["global_hidden"], hidden_size)?;
        let mut past_kv: HashMap<String, DynValue> = HashMap::new();
        for name in self.tts_meta.onnx.prefill_output_names.iter().skip(1) {
            let val = p_outs
                .remove(name)
                .ok_or_else(|| err(format!("missing prefill output {name}")))?;
            past_kv.insert(name.replacen("present_", "past_", 1), val);
        }
        drop(p_outs);
        stats.prefill_ms = t_pre.elapsed().as_secs_f64() * 1000.0;

        let mut past_valid_len = seq_len as i32;
        let mut seen_mask = vec![0_i32; n_vq * codebook_size];
        let mut chunk_buf: Vec<i32> = Vec::with_capacity(chunk_frames * n_vq);
        let mut buffered_frames = 0usize;
        let mut first_chunk_emitted = false;

        let mut decode_step_buf = vec![audio_pad; n_vq + 1];
        decode_step_buf[0] = assist_slot;

        for _step in 0..self.config.max_frames {
            let t_ar = Instant::now();
            let u_text = vec![rng.next_f32()];
            let u_audio: Vec<f32> = (0..n_vq).map(|_| rng.next_f32()).collect();

            let l_outs = self
                .local
                .run(ort::inputs! {
                    "global_hidden" => Tensor::from_array(([1usize, hidden_size], global_hidden.clone())).map_err(err)?,
                    "repetition_seen_mask" => Tensor::from_array(([1usize, n_vq, codebook_size], seen_mask.clone())).map_err(err)?,
                    "assistant_random_u" => Tensor::from_array(([1usize], u_text)).map_err(err)?,
                    "audio_random_u" => Tensor::from_array(([1usize, n_vq], u_audio)).map_err(err)?,
                })
                .map_err(err)?;

            let (_, cont_slice) = l_outs["should_continue"]
                .try_extract_tensor::<i32>()
                .map_err(err)?;
            let should_continue = cont_slice.first().copied().unwrap_or(0) != 0;
            if !should_continue {
                stats.ar_ms += t_ar.elapsed().as_secs_f64() * 1000.0;
                break;
            }
            let (_, frame_slice) = l_outs["frame_token_ids"]
                .try_extract_tensor::<i32>()
                .map_err(err)?;
            if frame_slice.len() < n_vq {
                return Err(err(format!("frame_token_ids len {} < {n_vq}", frame_slice.len())));
            }
            for (ch_idx, &tok_id) in frame_slice[..n_vq].iter().enumerate() {
                if tok_id >= 0 && (tok_id as usize) < codebook_size {
                    seen_mask[ch_idx * codebook_size + tok_id as usize] = 1;
                }
                decode_step_buf[ch_idx + 1] = tok_id;
                chunk_buf.push(tok_id);
            }
            drop(l_outs);
            buffered_frames += 1;
            stats.frames += 1;

            let in_tensor: DynValue = Tensor::from_array(([1usize, 1, n_vq + 1], decode_step_buf.clone()))
                .map_err(err)?
                .into();
            let pv_tensor: DynValue = Tensor::from_array(([1usize], vec![past_valid_len]))
                .map_err(err)?
                .into();

            let mut d_feeds: Vec<(&str, SessionInputValue<'_>)> = Vec::with_capacity(2 + past_kv.len());
            d_feeds.push(("input_ids", (&in_tensor).into()));
            d_feeds.push(("past_valid_lengths", (&pv_tensor).into()));
            for name in self.tts_meta.onnx.decode_input_names.iter().skip(2) {
                let kv = past_kv
                    .get(name)
                    .ok_or_else(|| err(format!("missing decode kv input {name}")))?;
                d_feeds.push((name.as_str(), kv.into()));
            }
            let mut d_outs = self.decode.run(d_feeds).map_err(err)?;
            global_hidden = extract_last_hidden(&d_outs["global_hidden"], hidden_size)?;
            let mut next_kv: HashMap<String, DynValue> = HashMap::with_capacity(past_kv.len());
            for name in self.tts_meta.onnx.decode_output_names.iter().skip(1) {
                let val = d_outs
                    .remove(name)
                    .ok_or_else(|| err(format!("missing decode kv output {name}")))?;
                next_kv.insert(name.replacen("present_", "past_", 1), val);
            }
            drop(d_outs);
            past_kv = next_kv;
            past_valid_len += 1;
            stats.ar_ms += t_ar.elapsed().as_secs_f64() * 1000.0;

            if buffered_frames >= chunk_frames {
                let pcm = decode_and_stretch_chunk(
                    &mut self.codec,
                    &self.codec_meta,
                    &mut codec_state,
                    &mut downsampler,
                    &mut wsola,
                    &chunk_buf,
                    buffered_frames,
                    &mut stats.codec_ms,
                )?;
                chunk_buf.clear();
                buffered_frames = 0;
                if !pcm.is_empty() {
                    if !first_chunk_emitted {
                        first_chunk_emitted = true;
                        stats.ttfa_ms = t_total.elapsed().as_secs_f64() * 1000.0;
                    }
                    stats.out_samples += pcm.len();
                    if !on_chunk(&pcm) {
                        stats.cancelled = true;
                        stats.total_ms = t_total.elapsed().as_secs_f64() * 1000.0;
                        return Ok(stats);
                    }
                }
            }
        }

        if buffered_frames > 0 {
            let pcm = decode_and_stretch_chunk(
                &mut self.codec,
                &self.codec_meta,
                &mut codec_state,
                &mut downsampler,
                &mut wsola,
                &chunk_buf,
                buffered_frames,
                &mut stats.codec_ms,
            )?;
            chunk_buf.clear();
            if !pcm.is_empty() {
                if !first_chunk_emitted {
                    first_chunk_emitted = true;
                    stats.ttfa_ms = t_total.elapsed().as_secs_f64() * 1000.0;
                }
                stats.out_samples += pcm.len();
                if !on_chunk(&pcm) {
                    stats.cancelled = true;
                    stats.total_ms = t_total.elapsed().as_secs_f64() * 1000.0;
                    return Ok(stats);
                }
            }
        }

        // Flush downsampler FIR tail and WSOLA overlap buffer.
        let tail_24k = downsampler.finish();
        let mut tail_pcm = wsola.push(&tail_24k);
        tail_pcm.extend(wsola.finish());
        if !tail_pcm.is_empty() {
            if !first_chunk_emitted {
                stats.ttfa_ms = t_total.elapsed().as_secs_f64() * 1000.0;
            }
            stats.out_samples += tail_pcm.len();
            if !on_chunk(&tail_pcm) {
                stats.cancelled = true;
            }
        }

        stats.total_ms = t_total.elapsed().as_secs_f64() * 1000.0;
        Ok(stats)
    }

    pub fn synthesize_to_vec(&mut self, text: &str, speed: f32) -> Result<(Vec<i16>, SynthStats), String> {
        let mut pcm = Vec::new();
        let stats = self.synthesize_streaming(text, speed, |chunk| {
            pcm.extend_from_slice(chunk);
            true
        })?;
        Ok((pcm, stats))
    }
}

#[allow(clippy::too_many_arguments)]
fn decode_and_stretch_chunk(
    codec: &mut Session,
    codec_meta: &CodecMeta,
    state: &mut CodecStreamState,
    downsampler: &mut Downsampler48To24,
    wsola: &mut StreamingWsola,
    chunk_codes: &[i32],
    n_frames: usize,
    codec_ms: &mut f64,
) -> Result<Vec<i16>, String> {
    let t0 = Instant::now();
    let nq = codec_meta.codec_config.num_quantizers;
    let codes_tensor: DynValue = Tensor::from_array(([1usize, n_frames, nq], chunk_codes.to_vec()))
        .map_err(err)?
        .into();
    let len_tensor: DynValue = Tensor::from_array(([1usize], vec![n_frames as i32]))
        .map_err(err)?
        .into();

    let mut feeds: Vec<(&str, SessionInputValue<'_>)> = Vec::with_capacity(2 + state.feeds.len());
    feeds.push(("audio_codes", (&codes_tensor).into()));
    feeds.push(("audio_code_lengths", (&len_tensor).into()));
    for (k, v) in &state.feeds {
        feeds.push((k.as_str(), v.into()));
    }
    let mut outs = codec.run(feeds).map_err(err)?;

    let (_, len_slice) = outs["audio_lengths"].try_extract_tensor::<i32>().map_err(err)?;
    let audio_len = len_slice.first().copied().unwrap_or(0).max(0) as usize;

    let (shape, audio_slice) = outs["audio"].try_extract_tensor::<f32>().map_err(err)?;
    let channels = shape.get(1).copied().unwrap_or(2) as usize;
    let stride = shape.get(2).copied().unwrap_or(audio_len as i64) as usize;
    let samples_24k = if audio_len > 0 && channels >= 2 && stride >= audio_len {
        let left = &audio_slice[..audio_len];
        let right = &audio_slice[stride..stride + audio_len];
        downsampler.push_stereo(left, right)
    } else if audio_len > 0 && stride >= audio_len {
        let mono = &audio_slice[..audio_len];
        downsampler.push_stereo(mono, mono)
    } else {
        Vec::new()
    };

    for t in &codec_meta.streaming_decode.transformer_offsets {
        let v = outs
            .remove(&t.output_name)
            .ok_or_else(|| err(format!("missing codec output {}", t.output_name)))?;
        state.feeds.insert(t.input_name.clone(), v);
    }
    for a in &codec_meta.streaming_decode.attention_caches {
        for (in_name, out_name) in [
            (&a.offset_input_name, &a.offset_output_name),
            (&a.cached_keys_input_name, &a.cached_keys_output_name),
            (&a.cached_values_input_name, &a.cached_values_output_name),
            (&a.cached_positions_input_name, &a.cached_positions_output_name),
        ] {
            let v = outs
                .remove(out_name)
                .ok_or_else(|| err(format!("missing codec output {out_name}")))?;
            state.feeds.insert(in_name.clone(), v);
        }
    }
    drop(outs);
    *codec_ms += t0.elapsed().as_secs_f64() * 1000.0;

    Ok(wsola.push(&samples_24k))
}

fn extract_last_hidden(val: &DynValue, hidden_size: usize) -> Result<Vec<f32>, String> {
    let (shape, data) = val.try_extract_tensor::<f32>().map_err(err)?;
    match shape.len() {
        2 => {
            if data.len() < hidden_size {
                return Err(err(format!("global_hidden 2D len {} < {hidden_size}", data.len())));
            }
            Ok(data[..hidden_size].to_vec())
        }
        3 => {
            let seq = shape[1].max(0) as usize;
            if seq == 0 || data.len() < seq * hidden_size {
                return Err(err("empty 3D global_hidden".to_string()));
            }
            let start = (seq - 1) * hidden_size;
            Ok(data[start..start + hidden_size].to_vec())
        }
        other => Err(err(format!("unexpected global_hidden rank {other}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn read_proc_rss_mb() -> (f64, f64) {
        let Ok(txt) = fs::read_to_string("/proc/self/status") else {
            return (0.0, 0.0);
        };
        let mut rss = 0.0;
        let mut hwm = 0.0;
        for line in txt.lines() {
            if let Some(v) = line.strip_prefix("VmRSS:") {
                rss = v.split_whitespace().next().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0) / 1024.0;
            } else if let Some(v) = line.strip_prefix("VmHWM:") {
                hwm = v.split_whitespace().next().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0) / 1024.0;
            }
        }
        (rss, hwm)
    }

    fn write_wav_24k_mono(path: &Path, samples: &[i16]) {
        let data_bytes = (samples.len() * 2) as u32;
        let riff_size = 36 + data_bytes;
        let mut out = Vec::with_capacity(44 + data_bytes as usize);
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&riff_size.to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes()); // PCM
        out.extend_from_slice(&1u16.to_le_bytes()); // mono
        out.extend_from_slice(&24_000u32.to_le_bytes());
        out.extend_from_slice(&(24_000u32 * 2).to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data_bytes.to_le_bytes());
        for &s in samples {
            out.extend_from_slice(&s.to_le_bytes());
        }
        fs::write(path, out).unwrap();
    }

    /// End-to-end pure-Rust verification against real ONNX model pack and golden SP vectors:
    ///   MOSS_NANO_MODELS=... MOSS_NANO_GOLDEN=... MOSS_NANO_OUT=... \
    ///   cargo test --manifest-path plugins/voice-engine/Cargo.toml -p moss-nano-onnx --features ort -- --ignored rust_e2e_real_model --nocapture
    #[test]
    #[ignore]
    fn rust_e2e_real_model() {
        let models = PathBuf::from(std::env::var("MOSS_NANO_MODELS").expect("MOSS_NANO_MODELS"));
        assert!(crate::manifest::is_ready(&models), "missing files in {}", models.display());
        let out_dir = PathBuf::from(std::env::var("MOSS_NANO_OUT").expect("MOSS_NANO_OUT"));
        fs::create_dir_all(&out_dir).unwrap();

        let mut engine = Engine::load(&models, Config::default()).expect("Engine::load");
        let (rss_load, _) = read_proc_rss_mb();
        println!("RUST LOAD: {:.1} ms, VmRSS={rss_load:.1} MB", engine.load_ms);

        let texts = [
            ("call_zh", "嗯，这个想法挺有意思的。你先接着往下看，我去查一下这篇论文里提到的实验数据，等会儿查到了再叫你。"),
            ("brief_mix", "OpenAI 发布的模型在推理速度上提升很明显，但真正难的是在手机端同时兼顾自然度和低延迟。"),
            ("book_zh", "夜色渐渐沉了下来，窗外的雨滴敲在玻璃上，发出细密而有节奏的声响。他合上手里那本翻得有些卷边的书，靠在椅背上想了很久，忽然明白许多当时觉得过不去的坎，放在十年后的尺度里看，不过是人生轻轻拐过的一个弯。"),
            ("book_en", "Consciousness is not something separate from the living body; rather, it emerges from the brain's continuous effort to predict and regulate the world within and around us."),
            ("long_book_zh", "人类对注意力的误解，往往始于把它当成一束可以随意开关的手电筒。事实上，注意力更像一条在复杂地形中蜿蜒前行的河流，任何微小的焦虑、疲惫或环境噪音，都会在不知不觉间改变它的流向。当你试图强迫自己专注在密密麻麻的字句上时，真正消耗精力的往往不是阅读本身，而是大脑在抗拒分心时产生的内耗。真正持久的深度阅读，从来不是咬牙坚持出来的，而是在安静的节奏里慢慢沉进去的。"),
        ];

        for (tid, text) in texts {
            let mut chunk_count = 0usize;
            let mut samples = Vec::new();
            let stats = engine
                .synthesize_streaming(text, DEFAULT_SPEED, |pcm| {
                    chunk_count += 1;
                    samples.extend_from_slice(pcm);
                    true
                })
                .expect("synth");
            let dur_s = samples.len() as f64 / 24_000.0;
            let rtf = (stats.total_ms / 1000.0) / dur_s;
            let ms_per_frame = stats.ar_ms / stats.frames.max(1) as f64;
            let ss: f64 = samples.iter().map(|&s| (s as f64 / 32768.0).powi(2)).sum();
            let rms_db = 20.0 * ((ss / samples.len().max(1) as f64).sqrt() + 1e-12).log10();
            println!(
                "[RUST E2E {tid}] frames={} chunks={chunk_count} dur={dur_s:.2}s total={:.2}s rtf={rtf:.3} ttfa={:.1}ms ms/f={ms_per_frame:.2} rms={rms_db:.1}dB",
                stats.frames,
                stats.total_ms / 1000.0,
                stats.ttfa_ms
            );
            assert!(dur_s > 2.0, "{tid} unexpectedly short: {dur_s}s");
            assert!(rms_db > -40.0, "{tid} unexpectedly quiet: {rms_db}dB");
            write_wav_24k_mono(&out_dir.join(format!("rust_{tid}_090_24k.wav")), &samples);
        }

        // Barge-in cancel check: return false on 2nd chunk
        let mut cancel_chunks = 0usize;
        let cstats = engine
            .synthesize_streaming(texts[2].1, DEFAULT_SPEED, |_| {
                cancel_chunks += 1;
                cancel_chunks < 2
            })
            .expect("cancel synth");
        assert!(cstats.cancelled && cancel_chunks == 2 && cstats.frames < 15);
        let (rss_end, hwm_end) = read_proc_rss_mb();
        println!("RUST MEM: VmRSS={rss_end:.1} MB, VmHWM={hwm_end:.1} MB, cancel_frames={}", cstats.frames);
    }
}
