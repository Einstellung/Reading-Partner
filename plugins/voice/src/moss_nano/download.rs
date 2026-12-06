//! Resumable + SHA-256-verified downloader for the 10-file `MOSS-TTS-Nano` pack.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;

use crate::kokoro::download::{content_range_start, sha256_file, MODELS_DIR};
use moss_nano_onnx::manifest::{self, ModelFile, ModelSource};

const ATTEMPTS: u32 = 4;
const HEAD_TIMEOUT: Duration = Duration::from_secs(30);
const CHUNK_TIMEOUT: Duration = Duration::from_secs(45);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MossNanoFileStatus {
    pub path: String,
    pub size: u64,
    pub have: u64,
    pub ready: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MossNanoStatus {
    pub pack_version: String,
    pub source: ModelSource,
    pub configured: bool,
    pub root: String,
    pub running: bool,
    pub current: Option<String>,
    pub error: Option<String>,
    pub ready: bool,
    pub have_bytes: u64,
    pub total_bytes: u64,
    pub files: Vec<MossNanoFileStatus>,
}

#[derive(Default)]
struct State {
    running: bool,
    current: Option<String>,
    error: Option<String>,
}

pub struct Downloader {
    pack_base: PathBuf,
    root: PathBuf,
    state: Mutex<State>,
}

fn part_path(dst: &Path) -> PathBuf {
    let mut os = dst.as_os_str().to_os_string();
    os.push(".part");
    PathBuf::from(os)
}

fn complete(dst: &Path, size: u64) -> bool {
    fs::metadata(dst).map(|m| m.is_file() && m.len() == size).unwrap_or(false)
}

fn file_status(file: &ModelFile, root: &Path) -> MossNanoFileStatus {
    let dst = root.join(file.path);
    let ready = complete(&dst, file.size);
    let have = if ready {
        file.size
    } else {
        fs::metadata(part_path(&dst)).map(|m| m.len().min(file.size)).unwrap_or(0)
    };
    MossNanoFileStatus { path: file.path.to_string(), size: file.size, have, ready }
}

pub fn is_source_configured(source: &ModelSource) -> bool {
    let repo = source.tts_repo.trim();
    !repo.is_empty() && !repo.contains("YOUR_HF_ORG")
}

impl Downloader {
    pub fn new(base: &Path) -> Self {
        Self::at(&base.join(MODELS_DIR))
    }

    /// `models_dir` is `<app_local_data>/voice-models` (or Android `noBackupDir/voice-models`).
    pub fn at(models_dir: &Path) -> Self {
        let rel = manifest::DIR.strip_prefix("voice-models/").unwrap_or(manifest::DIR);
        let pack_base = models_dir.join(rel);
        let root = pack_base.join(manifest::PACK_VERSION);
        Self { pack_base, root, state: Mutex::new(State::default()) }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn source(&self) -> ModelSource {
        ModelSource::load_or_default(&self.pack_base)
    }

    pub fn configure_source(&self, source: &ModelSource) -> std::io::Result<()> {
        fs::create_dir_all(&self.pack_base)?;
        let json = serde_json::to_vec_pretty(source).map_err(std::io::Error::other)?;
        fs::write(self.pack_base.join("source.json"), json)
    }

    pub fn prepare_root(&self) -> std::io::Result<&Path> {
        fs::create_dir_all(&self.root)?;
        Ok(&self.root)
    }

    pub fn is_ready(&self) -> bool {
        manifest::all_files().iter().all(|f| complete(&self.root.join(f.path), f.size))
    }

    pub fn status(&self) -> MossNanoStatus {
        let st = self.state.lock().unwrap();
        let source = self.source();
        let files: Vec<MossNanoFileStatus> =
            manifest::all_files().iter().map(|f| file_status(f, &self.root)).collect();
        let have_bytes: u64 = files.iter().map(|f| f.have).sum();
        let total_bytes = manifest::TOTAL_BYTES;
        let ready = files.iter().all(|f| f.ready);
        MossNanoStatus {
            pack_version: manifest::PACK_VERSION.to_string(),
            configured: is_source_configured(&source),
            source,
            root: self.root.display().to_string(),
            running: st.running,
            current: st.current.clone(),
            error: st.error.clone(),
            ready,
            have_bytes,
            total_bytes,
            files,
        }
    }

    pub fn start(self: &Arc<Self>, source_override: Option<ModelSource>) -> bool {
        {
            let mut st = self.state.lock().unwrap();
            if st.running {
                return false;
            }
            if let Some(src) = source_override.as_ref() {
                if let Err(e) = self.configure_source(src) {
                    st.error = Some(format!("Saving MOSS-Nano source config: {e}"));
                    return false;
                }
            }
            let source = self.source();
            if !is_source_configured(&source) {
                st.error = Some(
                    "MOSS-Nano Hugging Face repository is not configured yet. Provide source.ttsRepo first."
                        .into(),
                );
                return false;
            }
            st.running = true;
            st.error = None;
            st.current = None;
        }
        let this = Arc::clone(self);
        let source = self.source();
        tauri::async_runtime::spawn(async move {
            let result = this.run(&source).await;
            let mut st = this.state.lock().unwrap();
            st.running = false;
            st.current = None;
            st.error = result.err();
        });
        true
    }

    pub async fn run(&self, source: &ModelSource) -> Result<(), String> {
        let all = manifest::all_files();
        self.run_files(source, all).await
    }

    async fn run_files(&self, source: &ModelSource, files: &[ModelFile]) -> Result<(), String> {
        if !is_source_configured(source) {
            return Err(
                "MOSS-Nano Hugging Face repository is not configured yet. Provide source.ttsRepo first."
                    .into(),
            );
        }
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("No HTTP client: {e}"))?;
        for file in files {
            self.state.lock().unwrap().current = Some(file.path.to_string());
            let url = manifest::url_for(file, source);
            let dst = self.root.join(file.path);
            fetch(&client, file.path, &url, &dst, file.size, file.sha256).await?;
        }
        Ok(())
    }
}

async fn fetch(
    client: &reqwest::Client,
    name: &str,
    url: &str,
    dst: &Path,
    size: u64,
    sha256: &str,
) -> Result<(), String> {
    if complete(dst, size) {
        return Ok(());
    }
    if let Some(dir) = dst.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Creating {}: {e}", dir.display()))?;
    }
    let part = part_path(dst);
    let mut attempt = 0;
    loop {
        attempt += 1;
        match transfer(client, url, size, &part).await {
            Ok(()) => break,
            Err(e) if attempt < ATTEMPTS => {
                let _ = e;
                tokio::time::sleep(Duration::from_secs(2 * attempt as u64)).await;
            }
            Err(e) => return Err(format!("{name}: {e}")),
        }
    }
    let p = part.clone();
    let got = tauri::async_runtime::spawn_blocking(move || sha256_file(&p))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Hashing {name}: {e}"))?;
    if got != sha256 {
        let _ = fs::remove_file(&part);
        return Err(format!(
            "{name} did not match its sha256 (got {got}); it was deleted and will be fetched again."
        ));
    }
    fs::rename(&part, dst).map_err(|e| format!("Moving {name} into place: {e}"))
}

async fn transfer(
    client: &reqwest::Client,
    url: &str,
    size: u64,
    part: &Path,
) -> Result<(), String> {
    let mut have = fs::metadata(part).map(|m| m.len()).unwrap_or(0);
    if have > size {
        let _ = fs::remove_file(part);
        have = 0;
    }
    if have == size {
        return Ok(());
    }
    let mut req = client.get(url);
    if have > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={have}-"));
    }
    let mut resp = tokio::time::timeout(HEAD_TIMEOUT, req.send())
        .await
        .map_err(|_| "no response".to_string())?
        .map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    let mut out = match status {
        206 => {
            let start = resp
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(content_range_start);
            if start != Some(have) {
                let _ = fs::remove_file(part);
                return Err(format!("range answer starts at {start:?}, asked for {have}"));
            }
            OpenOptions::new().append(true).open(part).map_err(|e| e.to_string())?
        }
        200 => File::create(part).map_err(|e| e.to_string())?,
        416 => {
            let _ = fs::remove_file(part);
            return Err("range not satisfiable; starting over".into());
        }
        s => return Err(format!("HTTP {s}")),
    };
    loop {
        let chunk = tokio::time::timeout(CHUNK_TIMEOUT, resp.chunk())
            .await
            .map_err(|_| "transfer stalled".to_string())?
            .map_err(|e| e.to_string())?;
        let Some(chunk) = chunk else { break };
        out.write_all(&chunk).map_err(|e| e.to_string())?;
    }
    out.flush().map_err(|e| e.to_string())?;
    drop(out);
    let len = fs::metadata(part).map(|m| m.len()).unwrap_or(0);
    if len != size {
        return Err(format!("ended at {len} of {size} bytes"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("moss-dl-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn sha(bytes: &[u8]) -> String {
        Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn default_repo_is_configured_and_placeholder_repo_sets_error() {
        let dir = scratch("configured");
        let dl = Arc::new(Downloader::new(&dir));
        let st = dl.status();
        assert!(st.configured);
        assert_eq!(st.source.tts_repo, manifest::DEFAULT_TTS_REPO);

        assert!(!dl.start(Some(ModelSource {
            tts_repo: "YOUR_HF_ORG/placeholder".into(),
            ..ModelSource::default()
        })));
        let st2 = dl.status();
        assert!(!st2.configured);
        assert!(st2.error.as_deref().unwrap_or("").contains("not configured"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn resumes_partial_download_and_verifies_sha256() {
        let body: &'static [u8] = b"0123456789abcdefghij";
        let digest = Box::leak(sha(body).into_boxed_str());
        let file = ModelFile {
            path: "tokenizer.model",
            size: body.len() as u64,
            sha256: digest,
            source: moss_nano_onnx::manifest::FileSource::Tts,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let asked_range = Arc::new(Mutex::new(None::<String>));
        let log = Arc::clone(&asked_range);
        std::thread::spawn(move || {
            if let Ok(mut stream) = listener.incoming().next().unwrap() {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                let _req = lines.next();
                let mut range = None;
                for line in lines.map_while(|l| l.ok()) {
                    if line.is_empty() {
                        break;
                    }
                    if let Some(v) = line.strip_prefix("range: ").or_else(|| line.strip_prefix("Range: ")) {
                        range = Some(v.to_string());
                    }
                }
                *log.lock().unwrap() = range.clone();
                let from = range
                    .as_deref()
                    .and_then(|r| r.strip_prefix("bytes="))
                    .and_then(|r| r.trim_end_matches('-').parse::<usize>().ok())
                    .unwrap_or(0);
                let slice = &body[from..];
                let head = format!(
                    "HTTP/1.1 206 Partial Content\r\ncontent-range: bytes {from}-{}/{}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    body.len() - 1,
                    body.len(),
                    slice.len()
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(slice);
            }
        });

        let dir = scratch("resume");
        let dl = Downloader::at(&dir);
        dl.prepare_root().unwrap();
        let part = part_path(&dl.root().join("tokenizer.model"));
        fs::write(&part, &body[..5]).unwrap();

        let source = ModelSource {
            hf_host: format!("http://{addr}"),
            tts_repo: "test-org/moss-nano".into(),
            tts_revision: "main".into(),
        };
        dl.configure_source(&source).unwrap();
        dl.run_files(&source, &[file]).await.unwrap();

        assert_eq!(asked_range.lock().unwrap().as_deref(), Some("bytes=5-"));
        assert_eq!(fs::read(dl.root().join("tokenizer.model")).unwrap(), body);
        assert!(!part.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
