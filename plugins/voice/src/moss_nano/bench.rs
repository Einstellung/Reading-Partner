//! Device benchmark behind `moss_nano_bench` (debug + `moss-nano` feature only).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::{Deserialize, Serialize};

use super::engine::{Config, Engine, ExecutionMode};
use super::{manifest, DEFAULT_SPEED, SAMPLE_RATE_HZ};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchArgs {
    pub texts: Vec<String>,
    #[serde(default)]
    pub modes: Vec<String>,
    #[serde(default = "default_threads")]
    pub threads: Vec<usize>,
    #[serde(default)]
    pub coreml_threads: Option<Vec<usize>>,
    #[serde(default)]
    pub speed: Option<f32>,
    #[serde(default = "default_reps")]
    pub reps: usize,
    #[serde(default)]
    pub use_coreml: bool,
    #[serde(default)]
    pub save_wav_dir: Option<String>,
    #[serde(default)]
    pub coreml_cache_dir: Option<String>,
    #[serde(default)]
    pub status_path: Option<String>,
    #[serde(default)]
    pub report_path: Option<String>,
    #[serde(default)]
    pub play_text: Option<String>,
}

fn default_threads() -> Vec<usize> {
    vec![2, 4]
}

fn default_reps() -> usize {
    1
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemSample {
    pub avail_mb: Option<f64>,
    pub max_rss_mb: Option<f64>,
}

pub fn sample_mem() -> MemSample {
    let max_rss_mb = unsafe {
        let mut ru: libc::rusage = std::mem::zeroed();
        if libc::getrusage(libc::RUSAGE_SELF, &mut ru) == 0 {
            #[cfg(any(target_os = "ios", target_os = "macos"))]
            let mb = ru.ru_maxrss as f64 / (1024.0 * 1024.0);
            #[cfg(not(any(target_os = "ios", target_os = "macos")))]
            let mb = ru.ru_maxrss as f64 / 1024.0;
            Some(mb)
        } else {
            None
        }
    };

    #[cfg(target_os = "ios")]
    let avail_mb = {
        extern "C" {
            fn os_proc_available_memory() -> usize;
        }
        let bytes = unsafe { os_proc_available_memory() };
        if bytes > 0 {
            Some(bytes as f64 / (1024.0 * 1024.0))
        } else {
            None
        }
    };
    #[cfg(not(target_os = "ios"))]
    let avail_mb = None;

    MemSample { avail_mb, max_rss_mb }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentenceTiming {
    pub index: usize,
    pub chars: usize,
    pub first_audio_ms: f64,
    pub total_ms: f64,
    pub prefill_ms: f64,
    pub ar_ms: f64,
    pub codec_ms: f64,
    pub audio_ms: f64,
    pub rtf: f64,
    pub frames: usize,
    pub peak: i16,
    pub rms_db: f64,
    pub wav_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunTiming {
    pub threads: usize,
    pub execution: String,
    pub load_ms: f64,
    pub cold_first_audio_ms: f64,
    pub cold_rtf: f64,
    pub sentences: Vec<SentenceTiming>,
    pub p50_first_audio_ms: f64,
    pub max_first_audio_ms: f64,
    pub median_rtf: f64,
    pub overall_rtf: f64,
    pub mem_before: MemSample,
    pub mem_after_load: MemSample,
    pub mem_after_synth: MemSample,
    pub mem_after_drop: MemSample,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedRun {
    pub mode: String,
    pub threads: usize,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchReport {
    pub pack_version: String,
    pub speed: f32,
    pub parallelism: usize,
    pub runs: Vec<RunTiming>,
    pub skipped: Vec<SkippedRun>,
    pub total_ms: f64,
}

pub fn resolve_rel(root: &Path, raw: &str) -> PathBuf {
    let p = Path::new(raw);
    if p.is_absolute() {
        p.to_path_buf()
    } else {
        root.parent().unwrap_or(root).join(p)
    }
}

fn median(xs: &[f64]) -> f64 {
    if xs.is_empty() {
        return 0.0;
    }
    let mut v = xs.to_vec();
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let m = v.len() / 2;
    if v.len() % 2 == 1 {
        v[m]
    } else {
        (v[m - 1] + v[m]) / 2.0
    }
}

fn parse_execution_mode(mode: &str) -> Result<ExecutionMode, String> {
    match mode {
        "cpu" => Ok(ExecutionMode::Cpu),
        "coreml-codec-nn" => {
            #[cfg(feature = "apple-coreml")]
            {
                Ok(ExecutionMode::AppleCoreMlCodecNn)
            }
            #[cfg(not(feature = "apple-coreml"))]
            {
                Err("Mode `coreml-codec-nn` requires building with `apple-coreml`.".into())
            }
        }
        "coreml-codec-mlprogram" | "coreml" | "apple-coreml-ane" => {
            #[cfg(feature = "apple-coreml")]
            {
                Ok(ExecutionMode::AppleCoreMlCodecMlProgram)
            }
            #[cfg(not(feature = "apple-coreml"))]
            {
                Err("Mode `coreml-codec-mlprogram` requires building with `apple-coreml`.".into())
            }
        }
        "coreml-local-codec" => {
            #[cfg(feature = "apple-coreml")]
            {
                Ok(ExecutionMode::AppleCoreMlLocalAndCodec)
            }
            #[cfg(not(feature = "apple-coreml"))]
            {
                Err("Mode `coreml-local-codec` requires building with `apple-coreml`.".into())
            }
        }
        "coreml-all" => {
            #[cfg(feature = "apple-coreml")]
            {
                Ok(ExecutionMode::AppleCoreMlAll)
            }
            #[cfg(not(feature = "apple-coreml"))]
            {
                Err("Mode `coreml-all` requires building with `apple-coreml`.".into())
            }
        }
        other => Err(format!("Unknown MOSS-Nano execution mode `{other}`.")),
    }
}

fn write_wav_pcm16_mono(path: &Path, sample_rate: u32, samples: &[i16]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("create wav dir: {e}"))?;
    }
    let data_len = (samples.len() * 2) as u32;
    let riff_len = 36u32.saturating_add(data_len);
    let byte_rate = sample_rate * 2;
    let mut buf = Vec::with_capacity(44 + data_len as usize);
    buf.extend_from_slice(b"RIFF");
    buf.extend_from_slice(&riff_len.to_le_bytes());
    buf.extend_from_slice(b"WAVE");
    buf.extend_from_slice(b"fmt ");
    buf.extend_from_slice(&16u32.to_le_bytes());
    buf.extend_from_slice(&1u16.to_le_bytes());
    buf.extend_from_slice(&1u16.to_le_bytes());
    buf.extend_from_slice(&sample_rate.to_le_bytes());
    buf.extend_from_slice(&byte_rate.to_le_bytes());
    buf.extend_from_slice(&2u16.to_le_bytes());
    buf.extend_from_slice(&16u16.to_le_bytes());
    buf.extend_from_slice(b"data");
    buf.extend_from_slice(&data_len.to_le_bytes());
    for &s in samples {
        buf.extend_from_slice(&s.to_le_bytes());
    }
    fs::write(path, buf).map_err(|e| format!("write wav {}: {e}", path.display()))
}

fn write_json(path: &Path, val: &impl Serialize) {
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    if let Ok(bytes) = serde_json::to_vec_pretty(val) {
        let _ = fs::write(path, bytes);
    }
}

fn timed(
    engine: &mut Engine,
    index: usize,
    text: &str,
    speed: f32,
    wav_out: Option<&Path>,
) -> Result<SentenceTiming, String> {
    let mut peak = 0i16;
    let mut sum_sq = 0.0f64;
    let mut count = 0usize;
    let mut recorded = Vec::new();

    let stats = engine.synthesize_streaming(text, speed, |pcm| {
        for &s in pcm {
            let a = s.saturating_abs();
            if a > peak {
                peak = a;
            }
            let f = s as f64 / 32768.0;
            sum_sq += f * f;
            count += 1;
        }
        if wav_out.is_some() {
            recorded.extend_from_slice(pcm);
        }
        true
    })?;

    let wav_path = match wav_out {
        Some(path) => {
            write_wav_pcm16_mono(path, SAMPLE_RATE_HZ, &recorded)?;
            Some(path.display().to_string())
        }
        None => None,
    };

    let rms_db = if count > 0 {
        20.0 * (sum_sq / count as f64).sqrt().max(1e-12).log10()
    } else {
        -120.0
    };
    let audio_ms = stats.out_samples as f64 * 1000.0 / SAMPLE_RATE_HZ as f64;
    let rtf = if audio_ms > 0.0 { stats.total_ms / audio_ms } else { 0.0 };
    Ok(SentenceTiming {
        index,
        chars: text.chars().count(),
        first_audio_ms: stats.ttfa_ms,
        total_ms: stats.total_ms,
        prefill_ms: stats.prefill_ms,
        ar_ms: stats.ar_ms,
        codec_ms: stats.codec_ms,
        audio_ms,
        rtf,
        frames: stats.frames,
        peak,
        rms_db,
        wav_path,
    })
}

pub fn run(root: &Path, args: &BenchArgs) -> Result<BenchReport, String> {
    let t_all = Instant::now();
    if args.texts.is_empty() {
        return Err("The bench needs at least one text string.".into());
    }
    let speed = args.speed.unwrap_or(DEFAULT_SPEED);
    let modes: Vec<String> = if !args.modes.is_empty() {
        args.modes.clone()
    } else if args.use_coreml {
        vec!["coreml-codec-mlprogram".to_string()]
    } else {
        vec!["cpu".to_string()]
    };
    let coreml_threads = args.coreml_threads.clone().unwrap_or_else(|| vec![4]);
    let wav_dir = args.save_wav_dir.as_deref().map(|d| resolve_rel(root, d));
    let cache_dir = args.coreml_cache_dir.as_deref().map(|d| resolve_rel(root, d));
    let status_file = args.status_path.as_deref().map(|p| resolve_rel(root, p));
    let report_file = args.report_path.as_deref().map(|p| resolve_rel(root, p));

    let mut runs = Vec::new();
    let mut skipped = Vec::new();

    for mode_name in &modes {
        let mode_threads = if mode_name == "cpu" {
            &args.threads
        } else {
            &coreml_threads
        };
        for &threads in mode_threads {
            if let Some(p) = status_file.as_deref() {
                write_json(
                    p,
                    &serde_json::json!({
                        "state": "running",
                        "currentMode": mode_name,
                        "currentThreads": threads,
                        "completedRuns": runs.len(),
                        "skippedRuns": skipped.len(),
                        "skipped": &skipped,
                    }),
                );
            }

            let execution = match parse_execution_mode(mode_name) {
                Ok(m) => m,
                Err(reason) => {
                    skipped.push(SkippedRun {
                        mode: mode_name.clone(),
                        threads,
                        reason,
                    });
                    continue;
                }
            };

            let mem_before = sample_mem();
            let cfg = Config {
                threads: threads.max(1),
                speed,
                execution,
                coreml_cache_dir: cache_dir.clone(),
                ..Config::default()
            };
            let mut engine = match Engine::load(root, cfg) {
                Ok(e) => e,
                Err(reason) => {
                    skipped.push(SkippedRun {
                        mode: mode_name.clone(),
                        threads,
                        reason,
                    });
                    continue;
                }
            };
            let load_ms = engine.load_ms;
            let mem_after_load = sample_mem();

            let cold = match timed(&mut engine, 0, &args.texts[0], speed, None) {
                Ok(c) => c,
                Err(reason) => {
                    drop(engine);
                    skipped.push(SkippedRun {
                        mode: mode_name.clone(),
                        threads,
                        reason,
                    });
                    continue;
                }
            };

            let mut sentences = Vec::new();
            let mut warm_err: Option<String> = None;
            let reps = args.reps.max(1);
            'warm: for rep in 0..reps {
                for (i, text) in args.texts.iter().enumerate() {
                    let wav_out = if rep == 0 {
                        wav_dir.as_deref().map(|d| d.join(format!("{mode_name}_t{threads}_s{i}.wav")))
                    } else {
                        None
                    };
                    match timed(&mut engine, i, text, speed, wav_out.as_deref()) {
                        Ok(s) => sentences.push(s),
                        Err(e) => {
                            warm_err = Some(e);
                            break 'warm;
                        }
                    }
                }
            }
            if let Some(reason) = warm_err {
                drop(engine);
                skipped.push(SkippedRun {
                    mode: mode_name.clone(),
                    threads,
                    reason,
                });
                continue;
            }

            let mem_after_synth = sample_mem();
            drop(engine);
            let mem_after_drop = sample_mem();

            let firsts: Vec<f64> = sentences.iter().map(|s| s.first_audio_ms).collect();
            let rtfs: Vec<f64> = sentences.iter().map(|s| s.rtf).collect();
            let sum_audio: f64 = sentences.iter().map(|s| s.audio_ms).sum();
            let sum_total: f64 = sentences.iter().map(|s| s.total_ms).sum();
            runs.push(RunTiming {
                threads,
                execution: mode_name.clone(),
                load_ms,
                cold_first_audio_ms: cold.first_audio_ms,
                cold_rtf: cold.rtf,
                p50_first_audio_ms: median(&firsts),
                max_first_audio_ms: firsts.iter().cloned().fold(0.0, f64::max),
                median_rtf: median(&rtfs),
                overall_rtf: if sum_audio > 0.0 { sum_total / sum_audio } else { 0.0 },
                sentences,
                mem_before,
                mem_after_load,
                mem_after_synth,
                mem_after_drop,
            });

            if let Some(p) = status_file.as_deref() {
                write_json(
                    p,
                    &serde_json::json!({
                        "state": "running",
                        "lastCompletedMode": mode_name,
                        "lastCompletedThreads": threads,
                        "completedRuns": runs.len(),
                        "skippedRuns": skipped.len(),
                        "skipped": &skipped,
                    }),
                );
            }
        }
    }

    let report = BenchReport {
        pack_version: manifest::PACK_VERSION.to_string(),
        speed,
        parallelism: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0),
        runs,
        skipped,
        total_ms: t_all.elapsed().as_secs_f64() * 1000.0,
    };
    if let Some(p) = report_file.as_deref() {
        write_json(p, &report);
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_parse_with_defaults() {
        let a: BenchArgs = serde_json::from_str(r#"{"texts":["你好"]}"#).unwrap();
        assert_eq!(a.threads, vec![2, 4]);
        assert!(a.modes.is_empty());
        assert_eq!(a.coreml_threads, None);
        assert_eq!(a.reps, 1);
        assert!(!a.use_coreml);
        assert_eq!(a.speed, None);
    }
}
