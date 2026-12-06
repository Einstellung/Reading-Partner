//! Streaming 48 kHz stereo -> 24 kHz mono low-pass downsampler and pure-Rust WSOLA
//! (Verhelst & Roelands) time-scale modification preserving pitch.

use std::f32::consts::PI;

/// 15-tap symmetric linear-phase low-pass FIR filter (normalized sum = 1.0)
/// for anti-aliased 48 kHz -> 24 kHz decimation.
const FIR_LEN: usize = 15;
const FIR_HALF: usize = 7;

fn build_halfband_fir() -> [f32; FIR_LEN] {
    // Windowed sinc cutoff at 0.45 * Nyquist_24k (i.e. 10.8 kHz / 48 kHz = 0.225 cycles/sample)
    // using a Blackman-like taper (Kaiser-adjacent) normalized to exact unit DC gain.
    let fc = 0.225_f64;
    let mut taps = [0.0_f64; FIR_LEN];
    let mut sum = 0.0_f64;
    for i in 0..FIR_LEN {
        let m = i as f64 - FIR_HALF as f64;
        let sinc = if m.abs() < 1e-9 {
            2.0 * fc
        } else {
            let x = std::f64::consts::PI * m;
            (2.0 * fc * x).sin() / x
        };
        let n_frac = i as f64 / (FIR_LEN - 1) as f64;
        let w = 0.42 - 0.50 * (2.0 * std::f64::consts::PI * n_frac).cos()
            + 0.08 * (4.0 * std::f64::consts::PI * n_frac).cos();
        taps[i] = sinc * w;
        sum += taps[i];
    }
    let mut out = [0.0_f32; FIR_LEN];
    for i in 0..FIR_LEN {
        out[i] = (taps[i] / sum) as f32;
    }
    out
}

pub struct Downsampler48To24 {
    taps: [f32; FIR_LEN],
    hist: Vec<f32>,
    phase: usize,
}

impl Default for Downsampler48To24 {
    fn default() -> Self {
        Self::new()
    }
}

impl Downsampler48To24 {
    pub fn new() -> Self {
        Self {
            taps: build_halfband_fir(),
            // Pre-fill FIR_HALF zeros so causal filtering aligns symmetrically on stream start
            hist: vec![0.0_f32; FIR_HALF],
            phase: 0,
        }
    }

    pub fn reset(&mut self) {
        self.hist.clear();
        self.hist.resize(FIR_HALF, 0.0);
        self.phase = 0;
    }

    /// Feed planar 48 kHz stereo channels (`left`, `right`) of equal length and emit
    /// anti-aliased 24 kHz mono `f32` samples.
    pub fn push_stereo(&mut self, left: &[f32], right: &[f32]) -> Vec<f32> {
        let n = left.len().min(right.len());
        if n == 0 {
            return Vec::new();
        }
        self.hist.reserve(n);
        for i in 0..n {
            self.hist.push(0.5 * (left[i] + right[i]));
        }
        self.drain_ready(false)
    }

    /// Flush remaining tail samples at stream end.
    pub fn finish(&mut self) -> Vec<f32> {
        self.hist.resize(self.hist.len() + FIR_HALF, 0.0);
        let out = self.drain_ready(true);
        self.reset();
        out
    }

    fn drain_ready(&mut self, _flushing: bool) -> Vec<f32> {
        if self.hist.len() < FIR_LEN {
            return Vec::new();
        }
        let max_start = self.hist.len() - FIR_LEN;
        let mut out = Vec::with_capacity((max_start + 2) / 2);
        let mut idx = self.phase;
        while idx <= max_start {
            let mut acc = 0.0_f32;
            let slice = &self.hist[idx..idx + FIR_LEN];
            for k in 0..FIR_LEN {
                acc += slice[k] * self.taps[k];
            }
            out.push(acc);
            idx += 2;
        }
        // Keep trailing FIR_LEN - 1 samples for continuity; idx points to next input offset
        let consumed = idx.min(max_start + 1);
        self.hist.drain(..consumed);
        self.phase = idx - consumed;
        out
    }
}

/// Pure-Rust streaming WSOLA at 24 kHz mono.
///
/// Window `W = 960` (40 ms), synthesis hop `H_s = 480` (20 ms, exact 50% COLA for periodic Hann),
/// search half-width `delta = 240` (±10 ms).
pub struct StreamingWsola {
    rate: f32,
    hann: [f32; Self::W],
    in_buf: Vec<f32>,
    out_buf: Vec<f32>,
    /// Next output sample index in `out_buf` not yet emitted.
    out_ready_head: usize,
    /// Index in `in_buf` of the previous matched frame start (relative to `in_buf[0]`).
    prev_in_pos: usize,
    /// Next output frame start position (relative to current `out_buf` origin).
    next_out_pos: usize,
    /// Global analysis frame counter `k`.
    frame_idx: usize,
    /// Cumulative fractional input consumption offset after buffer trims.
    in_trimmed: usize,
    /// Total 24 kHz samples fed so far.
    total_in_samples: usize,
    /// Total PCM16 samples emitted so far.
    total_out_samples: usize,
    started: bool,
}

impl StreamingWsola {
    pub const W: usize = 960;
    pub const H_S: usize = 480;
    pub const DELTA: usize = 240;

    pub fn new(rate: f32) -> Self {
        let clamped = rate.clamp(0.5, 2.0);
        let mut hann = [0.0_f32; Self::W];
        for (i, slot) in hann.iter_mut().enumerate() {
            *slot = 0.5 * (1.0 - (2.0 * PI * i as f32 / Self::W as f32).cos());
        }
        Self {
            rate: clamped,
            hann,
            in_buf: Vec::with_capacity(4096),
            out_buf: Vec::with_capacity(4096),
            out_ready_head: 0,
            prev_in_pos: 0,
            next_out_pos: 0,
            frame_idx: 0,
            in_trimmed: 0,
            total_in_samples: 0,
            total_out_samples: 0,
            started: false,
        }
    }

    pub fn rate(&self) -> f32 {
        self.rate
    }

    fn is_identity(&self) -> bool {
        (self.rate - 1.0).abs() < 1e-4
    }

    pub fn push(&mut self, samples_24k: &[f32]) -> Vec<i16> {
        if samples_24k.is_empty() {
            return Vec::new();
        }
        self.total_in_samples += samples_24k.len();
        if self.is_identity() {
            let pcm: Vec<i16> = samples_24k.iter().map(|&s| float_to_i16(s)).collect();
            self.total_out_samples += pcm.len();
            return pcm;
        }
        self.in_buf.extend_from_slice(samples_24k);
        self.step(false)
    }

    pub fn finish(&mut self) -> Vec<i16> {
        if self.is_identity() {
            return Vec::new();
        }
        if self.total_in_samples == 0 {
            return Vec::new();
        }
        // Pad input tail so final nominal analysis windows can complete smoothly.
        let need_pad = Self::W + Self::DELTA + 32;
        self.in_buf.resize(self.in_buf.len() + need_pad, 0.0);
        let emitted_before = self.total_out_samples;
        let mut pcm = self.step(true);
        // Trim or pad exact expected length round(total_in / rate)
        let target_total = (self.total_in_samples as f64 / self.rate as f64).round() as usize;
        let target_rem = target_total.saturating_sub(emitted_before);
        if target_rem > pcm.len() {
            let avail = self.out_buf.len().saturating_sub(self.out_ready_head);
            let extra_take = (target_rem - pcm.len()).min(avail);
            for &s in &self.out_buf[self.out_ready_head..self.out_ready_head + extra_take] {
                pcm.push(float_to_i16(s));
            }
            while pcm.len() < target_rem {
                pcm.push(0);
            }
        } else {
            pcm.truncate(target_rem);
        }
        self.total_out_samples = emitted_before + pcm.len();
        pcm
    }

    fn step(&mut self, flushing: bool) -> Vec<i16> {
        let mut emitted = Vec::new();
        let valid_in_end = if flushing {
            self.total_in_samples
        } else {
            self.total_in_samples
        };

        if !self.started {
            if self.in_buf.len() < Self::W {
                if !flushing {
                    return emitted;
                }
                self.in_buf.resize(Self::W, 0.0);
            }
            if self.out_buf.len() < Self::W {
                self.out_buf.resize(Self::W, 0.0);
            }
            for i in 0..Self::W {
                self.out_buf[i] += self.in_buf[i] * self.hann[i];
            }
            self.prev_in_pos = 0;
            self.next_out_pos = Self::H_S;
            self.frame_idx = 1;
            self.started = true;
        }

        loop {
            let nom_global = (self.frame_idx as f64 * Self::H_S as f64 * self.rate as f64).round() as usize;
            if nom_global >= valid_in_end {
                break;
            }
            if !flushing {
                // Need up to max(nat_local + W, nom_local + delta + W) present in in_buf
                let nat_global = self.prev_in_pos + Self::H_S;
                let max_needed_global = (nat_global + Self::W).max(nom_global + Self::DELTA + Self::W);
                if max_needed_global > self.total_in_samples {
                    break;
                }
            }

            let nom_local = nom_global.saturating_sub(self.in_trimmed);
            let nat_local = (self.prev_in_pos + Self::H_S)
                .saturating_sub(self.in_trimmed)
                .min(self.in_buf.len().saturating_sub(Self::W));

            let tmpl = &self.in_buf[nat_local..nat_local + Self::W];
            let tmpl_e: f64 = tmpl.iter().map(|&v| (v as f64) * (v as f64)).sum();

            let lo = nom_local.saturating_sub(Self::DELTA);
            let hi_cap = self.in_buf.len().saturating_sub(Self::W);
            let hi = (nom_local + Self::DELTA).min(hi_cap);

            let best_local = if hi <= lo || tmpl_e < 1e-8 {
                nom_local.min(hi_cap)
            } else {
                let mut best_pos = nom_local.min(hi_cap);
                let mut best_ncc = f64::NEG_INFINITY;
                for m in lo..=hi {
                    let cand = &self.in_buf[m..m + Self::W];
                    let mut dot = 0.0_f64;
                    let mut win_e = 0.0_f64;
                    for j in 0..Self::W {
                        let a = cand[j] as f64;
                        let b = tmpl[j] as f64;
                        dot += a * b;
                        win_e += a * a;
                    }
                    let ncc = dot / (win_e * tmpl_e).max(1e-16).sqrt();
                    if ncc > best_ncc {
                        best_ncc = ncc;
                        best_pos = m;
                    }
                }
                best_pos
            };

            let needed_out = self.next_out_pos + Self::W;
            if self.out_buf.len() < needed_out {
                self.out_buf.resize(needed_out, 0.0);
            }
            let src = &self.in_buf[best_local..best_local + Self::W];
            let dst = &mut self.out_buf[self.next_out_pos..needed_out];
            for j in 0..Self::W {
                dst[j] += src[j] * self.hann[j];
            }

            // Everything strictly before `self.next_out_pos` is now fully overlap-added!
            while self.out_ready_head < self.next_out_pos {
                emitted.push(float_to_i16(self.out_buf[self.out_ready_head]));
                self.out_ready_head += 1;
            }
            if self.out_ready_head >= 4096 {
                let drop_n = self.out_ready_head;
                self.out_buf.drain(..drop_n);
                self.out_ready_head = 0;
                self.next_out_pos -= drop_n;
            }

            self.prev_in_pos = self.in_trimmed + best_local;
            self.next_out_pos += Self::H_S;
            self.frame_idx += 1;

            // Trim old input samples safely behind both next nominal search & prev_in_pos
            let next_nom = ((self.frame_idx as f64) * Self::H_S as f64 * self.rate as f64).round() as usize;
            let safe_floor = next_nom
                .saturating_sub(Self::DELTA + Self::W)
                .min(self.prev_in_pos);
            if safe_floor > self.in_trimmed + 4096 {
                let trim_by = safe_floor - self.in_trimmed;
                self.in_buf.drain(..trim_by);
                self.in_trimmed += trim_by;
            }
        }

        self.total_out_samples += emitted.len();
        emitted
    }
}

#[inline]
pub fn float_to_i16(s: f32) -> i16 {
    (s.clamp(-1.0, 1.0) * 32767.0).round() as i16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downsampler_preserves_dc_and_half_sample_count() {
        let mut ds = Downsampler48To24::new();
        let left = vec![0.5_f32; 15_360];
        let right = vec![0.5_f32; 15_360];
        let mut y = ds.push_stereo(&left, &right);
        y.extend(ds.finish());
        assert_eq!(y.len(), 7_680);
        // Interior steady-state matches 0.50
        for &s in &y[20..7_660] {
            assert!((s - 0.5).abs() < 1e-4, "expected 0.5, got {s}");
        }
    }

    #[test]
    fn wsola_identity_is_exact_passthrough() {
        let x: Vec<f32> = (0..4000).map(|i| (2.0 * PI * 440.0 * i as f32 / 24_000.0).sin() * 0.5).collect();
        let mut w = StreamingWsola::new(1.0);
        let mut out = w.push(&x[..1920]);
        out.extend(w.push(&x[1920..]));
        out.extend(w.finish());
        assert_eq!(out.len(), x.len());
        for (i, (&a, &b)) in x.iter().zip(out.iter()).enumerate() {
            assert_eq!(float_to_i16(a), b, "sample {i}");
        }
    }

    #[test]
    fn wsola_090_stretches_duration_and_preserves_440hz_pitch() {
        let sr = 24_000.0_f32;
        let x: Vec<f32> = (0..24_000)
            .map(|i| (2.0 * PI * 440.0 * i as f32 / sr).sin() * 0.4)
            .collect();
        let mut w = StreamingWsola::new(0.90);
        let mut out = Vec::new();
        for chunk in x.chunks(1920) {
            out.extend(w.push(chunk));
        }
        out.extend(w.finish());
        let expected = (x.len() as f64 / 0.90).round() as usize;
        let diff_pct = (out.len() as f64 - expected as f64).abs() / expected as f64 * 100.0;
        assert!(diff_pct < 1.0, "len={} expected={expected}", out.len());

        // Check zero-crossing frequency in interior [6000..18000] equals 440 Hz within 1%
        let seg = &out[6000..18000];
        let crossings = seg.windows(2).filter(|p| p[0] <= 0 && p[1] > 0).count();
        let est_hz = crossings as f32 / (seg.len() as f32 / sr);
        assert!((est_hz - 440.0).abs() < 4.5, "est_hz={est_hz}");
    }
}
