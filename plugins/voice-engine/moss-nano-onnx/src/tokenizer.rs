//! Pure-Rust SentencePiece BPE + `precompiled_charsmap` normalizer and prompt builder
//! for `MOSS-TTS-Nano` (`tokenizer.model`). Zero C++ / HuggingFace runtime dependencies.

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PieceType {
    Normal = 1,
    Unknown = 2,
    Control = 3,
    UserDefined = 4,
    Unused = 5,
    Byte = 6,
}

impl PieceType {
    fn from_u64(v: u64) -> Self {
        match v {
            1 => Self::Normal,
            2 => Self::Unknown,
            3 => Self::Control,
            4 => Self::UserDefined,
            5 => Self::Unused,
            6 => Self::Byte,
            _ => Self::Normal,
        }
    }
}

#[derive(Debug, Clone)]
struct PieceEntry {
    piece: String,
    score: f32,
    kind: PieceType,
}

#[derive(Debug, Clone)]
struct NormalizerSpec {
    precompiled_charsmap: Vec<u8>,
    add_dummy_prefix: bool,
    remove_extra_whitespaces: bool,
    escape_whitespaces: bool,
}

impl Default for NormalizerSpec {
    fn default() -> Self {
        Self {
            precompiled_charsmap: Vec::new(),
            add_dummy_prefix: true,
            remove_extra_whitespaces: true,
            escape_whitespaces: true,
        }
    }
}

#[derive(Debug, Clone)]
pub struct PromptTokens {
    pub im_start_token_id: i32,
    pub im_end_token_id: i32,
    pub audio_start_token_id: i32,
    pub audio_pad_token_id: i32,
    pub audio_assistant_slot_token_id: i32,
    pub n_vq: usize,
}

/// Pure-Rust SentencePiece BPE tokenizer loaded directly from `tokenizer.model`.
pub struct SpTokenizer {
    pieces: Vec<PieceEntry>,
    piece_to_id: HashMap<String, i32>,
    user_defined: Vec<(String, i32)>,
    byte_tokens: [i32; 256],
    unk_id: i32,
    byte_fallback: bool,
    normalizer: NormalizerSpec,
    trie: Vec<u32>,
    norm_pool: Vec<u8>,
}

impl SpTokenizer {
    pub fn from_file(path: &Path) -> Result<Self, String> {
        let bytes = fs::read(path)
            .map_err(|e| format!("MOSS tokenizer read {}: {e}", path.display()))?;
        Self::from_bytes(&bytes)
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        let mut pieces = Vec::new();
        let mut unk_id: i32 = 0;
        let mut byte_fallback = false;
        let mut normalizer = NormalizerSpec::default();

        let mut cur = bytes;
        while !cur.is_empty() {
            let (tag, rest) = read_varint(cur)?;
            cur = rest;
            let field = tag >> 3;
            let wire = tag & 7;
            match (field, wire) {
                (1, 2) => {
                    let (sub, next) = read_len_delim(cur)?;
                    cur = next;
                    pieces.push(parse_sentence_piece(sub)?);
                }
                (2, 2) => {
                    let (sub, next) = read_len_delim(cur)?;
                    cur = next;
                    parse_trainer_spec(sub, &mut unk_id, &mut byte_fallback)?;
                }
                (3, 2) => {
                    let (sub, next) = read_len_delim(cur)?;
                    cur = next;
                    normalizer = parse_normalizer_spec(sub)?;
                }
                (_, _) => {
                    cur = skip_field(cur, wire)?;
                }
            }
        }

        if pieces.is_empty() {
            return Err("MOSS tokenizer: empty vocabulary in tokenizer.model".into());
        }

        let mut piece_to_id = HashMap::with_capacity(pieces.len());
        let mut user_defined = Vec::new();
        let mut byte_tokens = [unk_id; 256];

        for (idx, entry) in pieces.iter().enumerate() {
            let id = idx as i32;
            piece_to_id.entry(entry.piece.clone()).or_insert(id);
            if entry.kind == PieceType::UserDefined && !entry.piece.is_empty() {
                user_defined.push((entry.piece.clone(), id));
            }
            if entry.kind == PieceType::Byte && entry.piece.len() == 6
                && entry.piece.starts_with("<0x") && entry.piece.ends_with('>')
            {
                if let Ok(b) = u8::from_str_radix(&entry.piece[3..5], 16) {
                    byte_tokens[b as usize] = id;
                }
            }
        }
        // Longest user-defined symbol wins on greedy scan.
        user_defined.sort_by(|a, b| b.0.len().cmp(&a.0.len()));

        let (trie, norm_pool) = decode_precompiled_charsmap(&normalizer.precompiled_charsmap)?;

        Ok(Self {
            pieces,
            piece_to_id,
            user_defined,
            byte_tokens,
            unk_id,
            byte_fallback,
            normalizer,
            trie,
            norm_pool,
        })
    }

    pub fn vocab_size(&self) -> usize {
        self.pieces.len()
    }

    /// Encode text matching HuggingFace `encode(text, add_special_tokens=False)`.
    pub fn encode(&self, text: &str) -> Vec<i32> {
        if text.is_empty() {
            return Vec::new();
        }
        let space_ch = if self.normalizer.escape_whitespaces { '▁' } else { ' ' };
        let mut space_buf = [0u8; 4];
        let space_str = space_ch.encode_utf8(&mut space_buf);

        let segments = self.split_user_defined(text);
        let mut out = Vec::new();
        let mut has_any = false;
        let mut pending_space = false;

        for seg in segments {
            match seg {
                Segment::UserDefined(id) => {
                    if !has_any {
                        if self.normalizer.add_dummy_prefix {
                            self.encode_bpe(space_str, &mut out);
                        }
                    } else if pending_space {
                        self.encode_bpe(space_str, &mut out);
                        pending_space = false;
                    }
                    has_any = true;
                    out.push(id);
                }
                Segment::Text(slice) => {
                    let norm = self.normalize_segment(
                        slice,
                        space_ch,
                        &mut has_any,
                        &mut pending_space,
                    );
                    if !norm.is_empty() {
                        self.encode_bpe(&norm, &mut out);
                    }
                }
            }
        }
        out
    }

    /// Build the exact zero-reference `continuation` prompt sequence matching
    /// `prompting.py::build_prompt_token_ids(...) + [audio_start_token_id]`.
    pub fn build_zero_ref_prompt_ids(&self, text: &str, cfg: &PromptTokens) -> Vec<i32> {
        const USER_PREFIX: &str = "user\n<user_inst>\n- Reference(s):\nNone\n- Instruction:\nNone\n- Tokens:\nNone\n- Quality:\nNone\n- Sound Event:\nNone\n- Ambient Sound:\nNone\n- Language:\nNone\n- Text:\n";
        const USER_END: &str = "\n</user_inst>";
        const TURN_NL: &str = "\n";
        const ASSISTANT_ROLE: &str = "assistant\n";

        let mut ids = Vec::with_capacity(256);
        ids.push(cfg.im_start_token_id);
        ids.extend(self.encode(USER_PREFIX));
        ids.extend(self.encode(text));
        ids.extend(self.encode(USER_END));
        ids.push(cfg.im_end_token_id);
        ids.extend(self.encode(TURN_NL));
        ids.push(cfg.im_start_token_id);
        ids.extend(self.encode(ASSISTANT_ROLE));
        ids.push(cfg.audio_start_token_id);
        ids
    }

    /// Pack text prompt IDs into `[1, seq_len, row_width]` (`i32`) where channel 0 holds
    /// text token IDs and audio channels 1..n_vq are filled with `audio_pad_token_id`.
    pub fn build_zero_ref_input_rows(&self, text: &str, cfg: &PromptTokens) -> (Vec<i32>, usize) {
        let prompt_ids = self.build_zero_ref_prompt_ids(text, cfg);
        let seq_len = prompt_ids.len();
        let width = cfg.n_vq + 1;
        let mut rows = vec![cfg.audio_pad_token_id; seq_len * width];
        for (i, &id) in prompt_ids.iter().enumerate() {
            rows[i * width] = id;
        }
        (rows, seq_len)
    }

    fn split_user_defined<'a>(&self, text: &'a str) -> Vec<Segment<'a>> {
        if self.user_defined.is_empty() {
            return vec![Segment::Text(text)];
        }
        let mut out = Vec::new();
        let mut last = 0;
        let mut i = 0;
        let bytes = text.as_bytes();
        while i < bytes.len() {
            let mut matched = None;
            for (sym, id) in &self.user_defined {
                if text[i..].starts_with(sym.as_str()) {
                    matched = Some((sym.len(), *id));
                    break;
                }
            }
            if let Some((len, id)) = matched {
                if i > last {
                    out.push(Segment::Text(&text[last..i]));
                }
                out.push(Segment::UserDefined(id));
                i += len;
                last = i;
            } else {
                let ch_len = text[i..].chars().next().map(char::len_utf8).unwrap_or(1);
                i += ch_len;
            }
        }
        if last < text.len() {
            out.push(Segment::Text(&text[last..]));
        }
        out
    }

    /// Normalize a text segment using SentencePiece `precompiled_charsmap` + continuous whitespace state.
    fn normalize_segment(
        &self,
        input: &str,
        space_ch: char,
        has_any: &mut bool,
        pending_space: &mut bool,
    ) -> String {
        if input.is_empty() {
            return String::new();
        }
        let mut replaced = String::with_capacity(input.len() + 16);
        let bytes = input.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            if let Some((match_len, pool_off)) = self.trie_longest_match(&bytes[i..]) {
                let rep = read_c_str(&self.norm_pool, pool_off);
                replaced.push_str(rep);
                i += match_len;
            } else {
                let ch = input[i..].chars().next().unwrap();
                replaced.push(ch);
                i += ch.len_utf8();
            }
        }

        let mut out = String::with_capacity(replaced.len() + 8);
        for ch in replaced.chars() {
            let is_space = ch == ' ';
            if is_space && self.normalizer.remove_extra_whitespaces {
                if *has_any {
                    *pending_space = true;
                }
                continue;
            }
            if !*has_any {
                if !is_space && self.normalizer.add_dummy_prefix {
                    out.push(space_ch);
                }
            } else if *pending_space {
                out.push(space_ch);
                *pending_space = false;
            }
            *has_any = true;
            out.push(if is_space { space_ch } else { ch });
        }
        out
    }

    fn trie_longest_match(&self, bytes: &[u8]) -> Option<(usize, usize)> {
        if self.trie.is_empty() || bytes.is_empty() {
            return None;
        }
        let mut node_pos = 0usize;
        let mut unit = self.trie[0];
        let mut best: Option<(usize, usize)> = None;

        for (idx, &b) in bytes.iter().enumerate() {
            node_pos ^= darts_offset(unit) ^ (b as usize);
            if node_pos >= self.trie.len() {
                break;
            }
            unit = self.trie[node_pos];
            // Label byte must match `b` and must not have bit 31 set
            if (unit & 0x8000_00FF) != (b as u32) {
                break;
            }
            if darts_has_leaf(unit) {
                let leaf_pos = node_pos ^ darts_offset(unit);
                if leaf_pos < self.trie.len() {
                    let val = (self.trie[leaf_pos] & 0x7FFF_FFFF) as usize;
                    best = Some((idx + 1, val));
                }
            }
        }
        best
    }

    fn encode_bpe(&self, normalized: &str, out: &mut Vec<i32>) {
        if normalized.is_empty() {
            return;
        }

        #[derive(Clone, Copy)]
        struct Sym {
            start: usize,
            end: usize,
            prev: usize,
            next: usize,
            alive: bool,
        }

        const NONE: usize = usize::MAX;
        let mut syms: Vec<Sym> = normalized
            .char_indices()
            .map(|(start, ch)| Sym {
                start,
                end: start + ch.len_utf8(),
                prev: NONE,
                next: NONE,
                alive: true,
            })
            .collect();

        if syms.is_empty() {
            return;
        }
        for i in 0..syms.len() {
            if i > 0 {
                syms[i].prev = i - 1;
            }
            if i + 1 < syms.len() {
                syms[i].next = i + 1;
            }
        }

        #[derive(Clone, Copy)]
        struct Candidate {
            score: f32,
            left: usize,
            right: usize,
            len: usize,
        }
        impl PartialEq for Candidate {
            fn eq(&self, other: &Self) -> bool {
                self.score == other.score && self.left == other.left
            }
        }
        impl Eq for Candidate {}
        impl PartialOrd for Candidate {
            fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
                Some(self.cmp(other))
            }
        }
        impl Ord for Candidate {
            fn cmp(&self, other: &Self) -> Ordering {
                self.score
                    .total_cmp(&other.score)
                    .then_with(|| other.left.cmp(&self.left))
            }
        }

        let try_pair = |syms: &[Sym], l: usize, r: usize, heap: &mut BinaryHeap<Candidate>| {
            if l == NONE || r == NONE || !syms[l].alive || !syms[r].alive {
                return;
            }
            let merged = &normalized[syms[l].start..syms[r].end];
            if let Some(&id) = self.piece_to_id.get(merged) {
                heap.push(Candidate {
                    score: self.pieces[id as usize].score,
                    left: l,
                    right: r,
                    len: syms[r].end - syms[l].start,
                });
            }
        };

        let mut heap = BinaryHeap::with_capacity(syms.len() * 2);
        for i in 0..syms.len().saturating_sub(1) {
            try_pair(&syms, i, i + 1, &mut heap);
        }

        while let Some(cand) = heap.pop() {
            let l = cand.left;
            let r = cand.right;
            if !syms[l].alive || !syms[r].alive || syms[l].next != r {
                continue;
            }
            if syms[r].end - syms[l].start != cand.len {
                continue;
            }
            // Merge right into left.
            syms[l].end = syms[r].end;
            let r_next = syms[r].next;
            syms[l].next = r_next;
            if r_next != NONE {
                syms[r_next].prev = l;
            }
            syms[r].alive = false;

            let l_prev = syms[l].prev;
            try_pair(&syms, l_prev, l, &mut heap);
            try_pair(&syms, l, r_next, &mut heap);
        }

        let mut cur = 0usize;
        while cur != NONE {
            if syms[cur].alive {
                let piece = &normalized[syms[cur].start..syms[cur].end];
                if let Some(&id) = self.piece_to_id.get(piece) {
                    out.push(id);
                } else if self.byte_fallback {
                    for &b in piece.as_bytes() {
                        out.push(self.byte_tokens[b as usize]);
                    }
                } else {
                    out.push(self.unk_id);
                }
            }
            cur = syms[cur].next;
        }
    }
}

enum Segment<'a> {
    UserDefined(i32),
    Text(&'a str),
}

#[inline]
fn darts_has_leaf(unit: u32) -> bool {
    (unit & 0x100) != 0
}

#[inline]
fn darts_offset(unit: u32) -> usize {
    let shift = ((unit & (1 << 9)) >> 6) as u32;
    ((unit >> 10) << shift) as usize
}

fn read_c_str(pool: &[u8], offset: usize) -> &str {
    if offset >= pool.len() {
        return "";
    }
    let slice = &pool[offset..];
    let end = slice.iter().position(|&b| b == 0).unwrap_or(slice.len());
    std::str::from_utf8(&slice[..end]).unwrap_or("")
}

fn decode_precompiled_charsmap(blob: &[u8]) -> Result<(Vec<u32>, Vec<u8>), String> {
    if blob.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    if blob.len() < 4 {
        return Err("MOSS tokenizer: truncated precompiled_charsmap".into());
    }
    let trie_bytes = u32::from_le_bytes([blob[0], blob[1], blob[2], blob[3]]) as usize;
    if trie_bytes % 4 != 0 || 4 + trie_bytes > blob.len() {
        return Err("MOSS tokenizer: invalid precompiled_charsmap trie size".into());
    }
    let mut trie = Vec::with_capacity(trie_bytes / 4);
    for chunk in blob[4..4 + trie_bytes].chunks_exact(4) {
        trie.push(u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    let pool = blob[4 + trie_bytes..].to_vec();
    Ok((trie, pool))
}

fn read_varint(mut b: &[u8]) -> Result<(u64, &[u8]), String> {
    let mut val = 0u64;
    let mut shift = 0u32;
    loop {
        let (&byte, rest) = b
            .split_first()
            .ok_or_else(|| "MOSS tokenizer: unexpected EOF reading varint".to_string())?;
        b = rest;
        val |= ((byte & 0x7F) as u64) << shift;
        if (byte & 0x80) == 0 {
            return Ok((val, b));
        }
        shift += 7;
        if shift >= 64 {
            return Err("MOSS tokenizer: varint overflow".into());
        }
    }
}

fn read_len_delim(b: &[u8]) -> Result<(&[u8], &[u8]), String> {
    let (len, rest) = read_varint(b)?;
    let len = len as usize;
    if rest.len() < len {
        return Err("MOSS tokenizer: truncated length-delimited field".into());
    }
    Ok((&rest[..len], &rest[len..]))
}

fn skip_field(b: &[u8], wire: u64) -> Result<&[u8], String> {
    match wire {
        0 => read_varint(b).map(|(_, r)| r),
        1 => b
            .get(8..)
            .ok_or_else(|| "MOSS tokenizer: truncated 64-bit field".into()),
        2 => read_len_delim(b).map(|(_, r)| r),
        5 => b
            .get(4..)
            .ok_or_else(|| "MOSS tokenizer: truncated 32-bit field".into()),
        _ => Err(format!("MOSS tokenizer: unsupported protobuf wire type {wire}")),
    }
}

fn parse_sentence_piece(mut b: &[u8]) -> Result<PieceEntry, String> {
    let mut piece = String::new();
    let mut score = 0.0_f32;
    let mut kind = PieceType::Normal;
    while !b.is_empty() {
        let (tag, rest) = read_varint(b)?;
        b = rest;
        match (tag >> 3, tag & 7) {
            (1, 2) => {
                let (s, next) = read_len_delim(b)?;
                b = next;
                piece = std::str::from_utf8(s)
                    .map_err(|e| format!("MOSS tokenizer UTF-8 piece: {e}"))?
                    .to_string();
            }
            (2, 5) => {
                let raw = b
                    .get(..4)
                    .ok_or_else(|| "MOSS tokenizer: truncated float score".to_string())?;
                b = &b[4..];
                score = f32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]);
            }
            (3, 0) => {
                let (v, next) = read_varint(b)?;
                b = next;
                kind = PieceType::from_u64(v);
            }
            (_, wire) => {
                b = skip_field(b, wire)?;
            }
        }
    }
    Ok(PieceEntry { piece, score, kind })
}

fn parse_trainer_spec(mut b: &[u8], unk_id: &mut i32, byte_fallback: &mut bool) -> Result<(), String> {
    while !b.is_empty() {
        let (tag, rest) = read_varint(b)?;
        b = rest;
        match (tag >> 3, tag & 7) {
            (35, 0) => {
                let (v, next) = read_varint(b)?;
                b = next;
                *byte_fallback = v != 0;
            }
            (40, 0) => {
                let (v, next) = read_varint(b)?;
                b = next;
                *unk_id = v as i32;
            }
            (_, wire) => {
                b = skip_field(b, wire)?;
            }
        }
    }
    Ok(())
}

fn parse_normalizer_spec(mut b: &[u8]) -> Result<NormalizerSpec, String> {
    let mut spec = NormalizerSpec::default();
    while !b.is_empty() {
        let (tag, rest) = read_varint(b)?;
        b = rest;
        match (tag >> 3, tag & 7) {
            (2, 2) => {
                let (bytes, next) = read_len_delim(b)?;
                b = next;
                spec.precompiled_charsmap = bytes.to_vec();
            }
            (3, 0) => {
                let (v, next) = read_varint(b)?;
                b = next;
                spec.add_dummy_prefix = v != 0;
            }
            (4, 0) => {
                let (v, next) = read_varint(b)?;
                b = next;
                spec.remove_extra_whitespaces = v != 0;
            }
            (5, 0) => {
                let (v, next) = read_varint(b)?;
                b = next;
                spec.escape_whitespaces = v != 0;
            }
            (_, wire) => {
                b = skip_field(b, wire)?;
            }
        }
    }
    Ok(spec)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn golden_sentencepiece_parity_when_model_present() {
        let Ok(model_dir) = std::env::var("MOSS_NANO_MODELS") else { return };
        let Ok(golden_path) = std::env::var("MOSS_NANO_GOLDEN") else { return };

        let tok = SpTokenizer::from_file(&PathBuf::from(&model_dir).join("tokenizer.model")).unwrap();
        let golden: serde_json::Value =
            serde_json::from_slice(&fs::read(golden_path).unwrap()).unwrap();

        for (name, case) in golden["tokens"].as_object().unwrap() {
            let text = case["text"].as_str().unwrap();
            let want: Vec<i32> = case["ids"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_i64().unwrap() as i32)
                .collect();
            let got = tok.encode(text);
            assert_eq!(got, want, "token mismatch on case '{name}': {text:?}");
        }

        let cfg = PromptTokens {
            im_start_token_id: 4,
            im_end_token_id: 5,
            audio_start_token_id: 6,
            audio_pad_token_id: 1024,
            audio_assistant_slot_token_id: 9,
            n_vq: 16,
        };
        for (name, case) in golden["prompts"].as_object().unwrap() {
            let text = case["text"].as_str().unwrap();
            let want: Vec<i32> = case["prompt_ids"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_i64().unwrap() as i32)
                .collect();
            let got = tok.build_zero_ref_prompt_ids(text, &cfg);
            assert_eq!(got, want, "prompt mismatch on '{name}'");
        }
    }
}
