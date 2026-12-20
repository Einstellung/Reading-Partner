//! Resumable + SHA-256-verified downloader and live Hugging Face update checker
//! for the 10-file `MOSS-TTS-Nano` pack.

use std::fs::{self};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::kokoro::download::{
    candidate_order, describe_reqwest_error, sha256_file, transfer_with_fallback, CONNECT_TIMEOUT,
    MODELS_DIR,
};
use moss_nano_onnx::manifest::{self, FileSource, ModelSource};

const API_TIMEOUT: Duration = Duration::from_secs(10);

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
    pub installed_revision: Option<String>,
    pub latest_revision: String,
    pub update_available: bool,
    pub update_bytes: u64,
    pub running: bool,
    pub current: Option<String>,
    pub error: Option<String>,
    pub ready: bool,
    pub have_bytes: u64,
    pub total_bytes: u64,
    pub files: Vec<MossNanoFileStatus>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFileMeta {
    pub path: String,
    pub size: u64,
    pub sha256: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blob_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPack {
    pub repo: String,
    pub revision: String,
    pub dir: String,
    pub files: Vec<InstalledFileMeta>,
}

#[derive(Debug, Clone)]
pub struct RemoteFileSpec {
    pub path: String,
    pub size: u64,
    pub sha256: Option<String>,
    pub blob_id: Option<String>,
    pub url: String,
    pub fallback_urls: Vec<String>,
    pub source: FileSource,
}

impl RemoteFileSpec {
    pub fn candidate_urls(&self) -> Vec<String> {
        let mut urls = vec![self.url.clone()];
        for fb in &self.fallback_urls {
            if !urls.contains(fb) {
                urls.push(fb.clone());
            }
        }
        urls
    }
}

#[derive(Debug, Clone)]
pub struct RemotePack {
    pub repo: String,
    pub revision: String,
    pub total_bytes: u64,
    pub files: Vec<RemoteFileSpec>,
}

#[derive(Debug, Deserialize)]
struct HfApiModel {
    #[serde(default)]
    sha: String,
    #[serde(default)]
    siblings: Vec<HfApiSibling>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HfApiSibling {
    rfilename: String,
    #[serde(default)]
    size: Option<u64>,
    #[serde(default)]
    blob_id: Option<String>,
    #[serde(default)]
    lfs: Option<HfApiLfs>,
}

#[derive(Debug, Deserialize)]
struct HfApiLfs {
    sha256: String,
    size: u64,
}

#[derive(Default)]
struct State {
    running: bool,
    current: Option<String>,
    error: Option<String>,
    remote_latest: Option<RemotePack>,
    prefer_fallback: bool,
}

pub struct Downloader {
    models_dir: PathBuf,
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

fn dir_name_for_revision(rev: &str) -> String {
    if rev == manifest::DEFAULT_TTS_REVISION {
        manifest::PACK_VERSION.to_string()
    } else {
        let clean: String = rev
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(12)
            .collect();
        if clean.is_empty() {
            manifest::PACK_VERSION.to_string()
        } else {
            format!("rev-{clean}")
        }
    }
}

pub fn is_source_configured(source: &ModelSource) -> bool {
    let repo = source.tts_repo.trim();
    !repo.is_empty() && !repo.contains("YOUR_HF_ORG")
}

pub fn remote_pack_from_manifest(source: &ModelSource) -> RemotePack {
    let files = manifest::all_files()
        .iter()
        .map(|f| {
            let mut urls = manifest::urls_for(f, source);
            let url = urls.remove(0);
            RemoteFileSpec {
                path: f.path.to_string(),
                size: f.size,
                sha256: Some(f.sha256.to_string()),
                blob_id: None,
                url,
                fallback_urls: urls,
                source: f.source,
            }
        })
        .collect();
    RemotePack {
        repo: source.tts_repo.clone(),
        revision: source.tts_revision.clone(),
        total_bytes: manifest::TOTAL_BYTES,
        files,
    }
}

pub fn parse_hf_api_pack(json_bytes: &[u8], source: &ModelSource) -> Result<RemotePack, String> {
    let model: HfApiModel =
        serde_json::from_slice(json_bytes).map_err(|e| format!("Invalid HF API JSON: {e}"))?;
    let sha = model.sha.trim();
    if sha.is_empty() {
        return Err("HF API response missing repository commit sha.".into());
    }
    let hosts = manifest::hf_hosts_for(source);
    let mut files = Vec::with_capacity(manifest::all_files().len());
    let mut total_bytes = 0u64;

    for f in manifest::all_files() {
        match f.source {
            FileSource::Tts => {
                let sib = model
                    .siblings
                    .iter()
                    .find(|s| s.rfilename == f.path)
                    .ok_or_else(|| {
                        format!("Hugging Face repo '{}' is missing '{}'.", source.tts_repo, f.path)
                    })?;
                let size = sib
                    .lfs
                    .as_ref()
                    .map(|l| l.size)
                    .or(sib.size)
                    .ok_or_else(|| format!("Hugging Face repo entry '{}' has no size.", f.path))?;
                let sha256 = sib.lfs.as_ref().map(|l| l.sha256.clone());
                let mut urls = hosts
                    .iter()
                    .map(|host| format!("{host}/{}/resolve/{sha}/{}", source.tts_repo, f.path))
                    .collect::<Vec<_>>();
                let url = urls.remove(0);
                total_bytes += size;
                files.push(RemoteFileSpec {
                    path: f.path.to_string(),
                    size,
                    sha256,
                    blob_id: sib.blob_id.clone(),
                    url,
                    fallback_urls: urls,
                    source: FileSource::Tts,
                });
            }
            FileSource::Codec => {
                let mut urls = hosts
                    .iter()
                    .map(|host| manifest::url_for_host(f, source, host))
                    .collect::<Vec<_>>();
                let url = urls.remove(0);
                total_bytes += f.size;
                files.push(RemoteFileSpec {
                    path: f.path.to_string(),
                    size: f.size,
                    sha256: Some(f.sha256.to_string()),
                    blob_id: None,
                    url,
                    fallback_urls: urls,
                    source: FileSource::Codec,
                });
            }
        }
    }

    Ok(RemotePack {
        repo: source.tts_repo.clone(),
        revision: sha.to_string(),
        total_bytes,
        files,
    })
}

fn file_matches_installed(inst: &InstalledFileMeta, rf: &RemoteFileSpec) -> bool {
    if inst.size != rf.size {
        return false;
    }
    if let Some(ref r_sha) = rf.sha256 {
        return inst.sha256 == *r_sha;
    }
    if let (Some(ib), Some(rb)) = (&inst.blob_id, &rf.blob_id) {
        return ib == rb;
    }
    true
}

pub fn pack_differs(installed: &InstalledPack, remote: &RemotePack) -> bool {
    if manifest::canonical_repo(&installed.repo) != manifest::canonical_repo(&remote.repo) {
        return true;
    }
    for rf in &remote.files {
        let Some(inst) = installed.files.iter().find(|f| f.path == rf.path) else {
            return true;
        };
        if !file_matches_installed(inst, rf) {
            return true;
        }
    }
    false
}

fn bytes_to_fetch(installed: Option<&InstalledPack>, target: &RemotePack) -> u64 {
    target
        .files
        .iter()
        .filter(|rf| {
            let Some(inst) = installed else { return true };
            !inst
                .files
                .iter()
                .find(|f| f.path == rf.path)
                .is_some_and(|f| file_matches_installed(f, rf))
        })
        .map(|rf| rf.size)
        .sum()
}

fn file_status(rf: &RemoteFileSpec, dir: &Path) -> MossNanoFileStatus {
    let dst = dir.join(&rf.path);
    let ready = complete(&dst, rf.size);
    let have = if ready {
        rf.size
    } else {
        fs::metadata(part_path(&dst)).map(|m| m.len().min(rf.size)).unwrap_or(0)
    };
    MossNanoFileStatus { path: rf.path.clone(), size: rf.size, have, ready }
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
        Self {
            models_dir: models_dir.to_path_buf(),
            pack_base,
            root,
            state: Mutex::new(State::default()),
        }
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

    pub fn active_pack(&self) -> Option<InstalledPack> {
        let current_path = self.pack_base.join("current.json");
        if let Ok(bytes) = fs::read(&current_path) {
            if let Ok(pack) = serde_json::from_slice::<InstalledPack>(&bytes) {
                let dir = self.pack_base.join(&pack.dir);
                let ok = !pack.files.is_empty()
                    && manifest::all_files().iter().all(|mf| {
                        pack.files
                            .iter()
                            .find(|pf| pf.path == mf.path)
                            .is_some_and(|pf| complete(&dir.join(&pf.path), pf.size))
                    });
                if ok {
                    return Some(pack);
                }
            }
        }
        if manifest::is_ready(&self.root) {
            return Some(InstalledPack {
                repo: manifest::DEFAULT_TTS_REPO.to_string(),
                revision: manifest::DEFAULT_TTS_REVISION.to_string(),
                dir: manifest::PACK_VERSION.to_string(),
                files: manifest::all_files()
                    .iter()
                    .map(|f| InstalledFileMeta {
                        path: f.path.to_string(),
                        size: f.size,
                        sha256: f.sha256.to_string(),
                        blob_id: None,
                    })
                    .collect(),
            });
        }
        None
    }

    pub fn active_dir(&self) -> Option<PathBuf> {
        self.active_pack().map(|p| self.pack_base.join(&p.dir))
    }

    pub fn is_ready(&self) -> bool {
        self.active_dir().is_some()
    }

    fn target_pack_locked(&self, source: &ModelSource, remote_latest: Option<&RemotePack>) -> RemotePack {
        if let Some(remote) = remote_latest {
            if remote.repo == source.tts_repo {
                return remote.clone();
            }
        }
        remote_pack_from_manifest(source)
    }

    pub fn status(&self) -> MossNanoStatus {
        let st = self.state.lock().unwrap();
        let source = self.source();
        let installed = self.active_pack();
        let target = self.target_pack_locked(&source, st.remote_latest.as_ref());
        let update_available = installed
            .as_ref()
            .is_some_and(|inst| pack_differs(inst, &target));
        let update_bytes = if update_available {
            bytes_to_fetch(installed.as_ref(), &target)
        } else {
            0
        };

        let display_dir = if !st.running && installed.is_some() && !update_available {
            installed
                .as_ref()
                .map(|p| self.pack_base.join(&p.dir))
                .unwrap_or_else(|| self.root.clone())
        } else {
            self.pack_base.join(dir_name_for_revision(&target.revision))
        };

        let files: Vec<MossNanoFileStatus> = target
            .files
            .iter()
            .map(|rf| file_status(rf, &display_dir))
            .collect();
        let have_bytes: u64 = if installed.is_some() && !st.running && !update_available {
            files.iter().map(|f| f.size).sum()
        } else {
            files.iter().map(|f| f.have).sum()
        };

        MossNanoStatus {
            pack_version: manifest::PACK_VERSION.to_string(),
            configured: is_source_configured(&source),
            source,
            root: installed
                .as_ref()
                .map(|p| self.pack_base.join(&p.dir).display().to_string())
                .unwrap_or_else(|| self.root.display().to_string()),
            installed_revision: installed.as_ref().map(|p| p.revision.clone()),
            latest_revision: target.revision,
            update_available,
            update_bytes,
            running: st.running,
            current: st.current.clone(),
            error: st.error.clone(),
            ready: installed.is_some(),
            have_bytes,
            total_bytes: target.total_bytes,
            files,
        }
    }

    pub async fn check_remote_update(&self) -> Result<bool, String> {
        let source = self.source();
        if !is_source_configured(&source) {
            return Ok(false);
        }
        let prefer_fallback = self.state.lock().unwrap().prefer_fallback;
        let (remote, used_fallback) = fetch_remote_pack(&source, prefer_fallback).await?;
        {
            let mut st = self.state.lock().unwrap();
            st.remote_latest = Some(remote.clone());
            st.prefer_fallback = used_fallback;
        }
        Ok(self
            .active_pack()
            .is_some_and(|inst| pack_differs(&inst, &remote)))
    }

    pub fn start(self: &Arc<Self>, source_override: Option<ModelSource>) -> bool {
        let (source, remote_hint) = {
            let mut st = self.state.lock().unwrap();
            if st.running {
                return false;
            }
            if let Some(src) = source_override.as_ref() {
                if let Err(e) = self.configure_source(src) {
                    st.error = Some(format!("Saving MOSS-Nano source config: {e}"));
                    return false;
                }
                st.remote_latest = None;
                st.prefer_fallback = false;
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
            (source, st.remote_latest.clone())
        };
        let this = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            let result = this.run_with_hint(&source, remote_hint).await;
            let mut st = this.state.lock().unwrap();
            st.running = false;
            st.current = None;
            st.error = result.err();
        });
        true
    }

    pub async fn run(&self, source: &ModelSource) -> Result<(), String> {
        self.run_with_hint(source, None).await
    }

    async fn run_with_hint(
        &self,
        source: &ModelSource,
        remote_hint: Option<RemotePack>,
    ) -> Result<(), String> {
        if !is_source_configured(source) {
            return Err(
                "MOSS-Nano Hugging Face repository is not configured yet. Provide source.ttsRepo first."
                    .into(),
            );
        }
        let remote = match remote_hint.filter(|r| r.repo == source.tts_repo) {
            Some(r) => r,
            None if source.hf_host.trim_end_matches('/') == manifest::DEFAULT_HF_HOST
                && source.tts_repo == manifest::DEFAULT_TTS_REPO =>
            {
                let prefer_fallback = self.state.lock().unwrap().prefer_fallback;
                match fetch_remote_pack(&source, prefer_fallback).await {
                    Ok((r, used_fallback)) => {
                        let mut st = self.state.lock().unwrap();
                        st.remote_latest = Some(r.clone());
                        st.prefer_fallback = used_fallback;
                        r
                    }
                    Err(_) => remote_pack_from_manifest(source),
                }
            }
            None => remote_pack_from_manifest(source),
        };
        self.run_remote_pack(&remote).await
    }

    #[cfg(test)]
    async fn run_files(&self, source: &ModelSource, files: &[manifest::ModelFile]) -> Result<(), String> {
        let remote = RemotePack {
            repo: source.tts_repo.clone(),
            revision: source.tts_revision.clone(),
            total_bytes: files.iter().map(|f| f.size).sum(),
            files: files
                .iter()
                .map(|f| {
                    let mut urls = manifest::urls_for(f, source);
                    let url = urls.remove(0);
                    RemoteFileSpec {
                        path: f.path.to_string(),
                        size: f.size,
                        sha256: Some(f.sha256.to_string()),
                        blob_id: None,
                        url,
                        fallback_urls: urls,
                        source: f.source,
                    }
                })
                .collect(),
        };
        self.run_remote_pack_to_dir(&remote, &dir_name_for_revision(&remote.revision), false)
            .await
    }

    async fn run_remote_pack(&self, remote: &RemotePack) -> Result<(), String> {
        let target_dir_name = dir_name_for_revision(&remote.revision);
        self.run_remote_pack_to_dir(remote, &target_dir_name, true)
            .await
    }

    async fn run_remote_pack_to_dir(
        &self,
        remote: &RemotePack,
        target_dir_name: &str,
        commit_manifest: bool,
    ) -> Result<(), String> {
        let client = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .build()
            .map_err(|e| format!("No HTTP client: {e}"))?;

        let prev_pack = self.active_pack();
        let prev_dir = prev_pack
            .as_ref()
            .map(|p| self.pack_base.join(&p.dir))
            .filter(|d| d != &self.pack_base.join(target_dir_name));
        let target_dir = self.pack_base.join(target_dir_name);
        fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Creating {}: {e}", target_dir.display()))?;

        let mut prefer_fallback = self.state.lock().unwrap().prefer_fallback;
        let mut installed_files = Vec::with_capacity(remote.files.len());
        for file in &remote.files {
            self.state.lock().unwrap().current = Some(file.path.clone());
            let dst = target_dir.join(&file.path);

            // Reuse unchanged verified file from previous active install directory if present.
            if !complete(&dst, file.size) {
                if let (Some(p_pack), Some(p_dir)) = (prev_pack.as_ref(), prev_dir.as_ref()) {
                    if p_pack
                        .files
                        .iter()
                        .find(|pf| pf.path == file.path)
                        .is_some_and(|pf| file_matches_installed(pf, file))
                    {
                        let prev_file = p_dir.join(&file.path);
                        if complete(&prev_file, file.size) {
                            if let Some(parent) = dst.parent() {
                                let _ = fs::create_dir_all(parent);
                            }
                            let _ = fs::copy(&prev_file, &dst);
                        }
                    }
                }
            }

            let res = fetch_remote_file(&client, file, &dst, &mut prefer_fallback).await;
            self.state.lock().unwrap().prefer_fallback = prefer_fallback;
            let sha256 = res?;
            installed_files.push(InstalledFileMeta {
                path: file.path.clone(),
                size: file.size,
                sha256,
                blob_id: file.blob_id.clone(),
            });
        }

        if commit_manifest {
            let new_pack = InstalledPack {
                repo: remote.repo.clone(),
                revision: remote.revision.clone(),
                dir: target_dir_name.to_string(),
                files: installed_files,
            };
            let json = serde_json::to_vec_pretty(&new_pack).map_err(|e| e.to_string())?;
            let current_part = self.pack_base.join("current.json.part");
            fs::write(&current_part, json).map_err(|e| format!("Writing current.json: {e}"))?;
            fs::rename(&current_part, self.pack_base.join("current.json"))
                .map_err(|e| format!("Activating current.json: {e}"))?;

            // Remove old MOSS-Nano revision dirs and obsolete legacy Kokoro directory.
            self.cleanup_replaced_dirs(target_dir_name);
        }
        Ok(())
    }

    fn cleanup_replaced_dirs(&self, keep_dir: &str) {
        if let Ok(entries) = fs::read_dir(&self.pack_base) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let name_s = name.to_string_lossy();
                if name_s != keep_dir
                    && (name_s == manifest::PACK_VERSION || name_s.starts_with("rev-"))
                    && entry.file_type().is_ok_and(|t| t.is_dir())
                {
                    let _ = fs::remove_dir_all(entry.path());
                }
            }
        }
        let kokoro_rel = crate::kokoro::manifest::DIR
            .strip_prefix("voice-models/")
            .unwrap_or(crate::kokoro::manifest::DIR);
        let legacy_kokoro = self.models_dir.join(kokoro_rel);
        if legacy_kokoro.is_dir() {
            let _ = fs::remove_dir_all(&legacy_kokoro);
        }
    }
}

async fn fetch_remote_pack_from_hosts(
    source: &ModelSource,
    hosts: &[String],
    prefer_fallback: bool,
) -> Result<(RemotePack, bool), String> {
    if hosts.is_empty() {
        return Err("Checking HF update: no host configured".into());
    }
    let client = reqwest::Client::builder()
        .connect_timeout(API_TIMEOUT)
        .timeout(API_TIMEOUT)
        .build()
        .map_err(|e| format!("No HTTP client: {e}"))?;
    let order = candidate_order(hosts.len(), prefer_fallback);
    let mut last_err = None;
    for idx in order {
        let host = hosts[idx].trim_end_matches('/');
        let url = format!("{host}/api/models/{}?blobs=true", source.tts_repo);
        let resp = match client.get(&url).send().await {
            Ok(resp) => resp,
            Err(e) => {
                last_err = Some(format!("Checking HF update: {}", describe_reqwest_error(&e)));
                continue;
            }
        };
        if !resp.status().is_success() {
            last_err = Some(format!("Checking HF update: HTTP {}", resp.status().as_u16()));
            continue;
        }
        let body = match resp.bytes().await {
            Ok(body) => body,
            Err(e) => {
                last_err = Some(format!("Reading HF update body: {}", describe_reqwest_error(&e)));
                continue;
            }
        };
        match parse_hf_api_pack(&body, source) {
            Ok(pack) => return Ok((pack, idx > 0)),
            Err(e) => last_err = Some(e),
        }
    }
    Err(last_err.unwrap_or_else(|| "Checking HF update: no host configured".into()))
}

async fn fetch_remote_pack(
    source: &ModelSource,
    prefer_fallback: bool,
) -> Result<(RemotePack, bool), String> {
    let hosts = manifest::hf_hosts_for(source);
    fetch_remote_pack_from_hosts(source, &hosts, prefer_fallback).await
}

async fn fetch_remote_file(
    client: &reqwest::Client,
    file: &RemoteFileSpec,
    dst: &Path,
    prefer_fallback: &mut bool,
) -> Result<String, String> {
    if complete(dst, file.size) {
        let d = dst.to_path_buf();
        return tauri::async_runtime::spawn_blocking(move || sha256_file(&d))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| format!("Hashing {}: {e}", file.path));
    }
    if let Some(dir) = dst.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Creating {}: {e}", dir.display()))?;
    }
    let part = part_path(dst);
    transfer_with_fallback(client, &file.candidate_urls(), file.size, &part, prefer_fallback)
        .await
        .map_err(|e| format!("{}: {e}", file.path))?;
    if file.path.ends_with(".json") {
        let raw = fs::read(&part).map_err(|e| format!("Reading {}: {e}", file.path))?;
        serde_json::from_slice::<serde_json::Value>(&raw)
            .map_err(|e| format!("{} is not valid JSON: {e}", file.path))?;
    }
    let p = part.clone();
    let got = tauri::async_runtime::spawn_blocking(move || sha256_file(&p))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Hashing {}: {e}", file.path))?;
    if let Some(expected) = file.sha256.as_deref() {
        if got != expected {
            let _ = fs::remove_file(&part);
            return Err(format!(
                "{} did not match its sha256 (got {got}); it was deleted and will be fetched again.",
                file.path
            ));
        }
    }
    fs::rename(&part, dst).map_err(|e| format!("Moving {} into place: {e}", file.path))?;
    Ok(got)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::io::{BufRead, BufReader, Write};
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

    #[test]
    fn legacy_repo_name_is_not_an_update() {
        let remote = remote_pack_from_manifest(&ModelSource::default());
        let installed = InstalledPack {
            repo: manifest::LEGACY_TTS_REPOS[0].into(),
            revision: manifest::DEFAULT_TTS_REVISION.into(),
            dir: manifest::PACK_VERSION.into(),
            files: manifest::all_files()
                .iter()
                .map(|f| InstalledFileMeta {
                    path: f.path.into(),
                    size: f.size,
                    sha256: f.sha256.into(),
                    blob_id: None,
                })
                .collect(),
        };
        assert!(!pack_differs(&installed, &remote));

        let mut changed = installed.clone();
        changed.files[0].sha256 = "0".repeat(64);
        assert!(pack_differs(&changed, &remote));

        let mut other = installed.clone();
        other.repo = "someone/else".into();
        assert!(pack_differs(&other, &remote));
    }

    #[test]
    fn hf_api_blobs_detect_real_weight_update_and_ignore_readme_commits() {
        let source = ModelSource::default();
        let installed = InstalledPack {
            repo: source.tts_repo.clone(),
            revision: manifest::DEFAULT_TTS_REVISION.into(),
            dir: manifest::PACK_VERSION.into(),
            files: manifest::all_files()
                .iter()
                .map(|f| InstalledFileMeta {
                    path: f.path.into(),
                    size: f.size,
                    sha256: f.sha256.into(),
                    blob_id: Some(format!("blob-{}", f.path)),
                })
                .collect(),
        };

        let siblings: Vec<_> = manifest::all_files()
            .iter()
            .filter(|f| f.source == FileSource::Tts)
            .map(|f| {
                serde_json::json!({
                    "rfilename": f.path,
                    "size": f.size,
                    "blobId": format!("blob-{}", f.path),
                    "lfs": if f.path.ends_with(".json") {
                        serde_json::Value::Null
                    } else {
                        serde_json::json!({ "sha256": f.sha256, "size": f.size })
                    }
                })
            })
            .collect();
        let same_payload = serde_json::to_vec(&serde_json::json!({
            "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "siblings": siblings,
        }))
        .unwrap();
        let same_remote = parse_hf_api_pack(&same_payload, &source).unwrap();
        assert!(!pack_differs(&installed, &same_remote), "README-only commit should not trigger update");

        let mut changed_siblings = siblings.clone();
        changed_siblings[2]["lfs"]["sha256"] = serde_json::json!(
            "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
        );
        let changed_payload = serde_json::to_vec(&serde_json::json!({
            "sha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            "siblings": changed_siblings,
        }))
        .unwrap();
        let changed_remote = parse_hf_api_pack(&changed_payload, &source).unwrap();
        assert!(pack_differs(&installed, &changed_remote));
        assert_eq!(bytes_to_fetch(Some(&installed), &changed_remote), manifest::FILES[2].size);
    }

    #[tokio::test]
    async fn atomic_replacement_reuses_unchanged_files_and_cleans_legacy_dirs() {
        let dir = scratch("replace");
        let models_dir = dir.join(MODELS_DIR);
        let dl = Downloader::at(&models_dir);

        // Prepare dummy Kokoro dir and Android listening file to ensure only Kokoro is cleaned.
        let legacy_kokoro = models_dir.join("kokoro-v1.1-zh/rev");
        let android_listen = models_dir.join("silero-vad-v6.0");
        fs::create_dir_all(&legacy_kokoro).unwrap();
        fs::create_dir_all(&android_listen).unwrap();
        fs::write(legacy_kokoro.join("model.onnx"), b"old-kokoro").unwrap();
        fs::write(android_listen.join("silero_vad.onnx"), b"keep-listen").unwrap();

        let mock_names: Vec<&str> = manifest::all_files().iter().map(|f| f.path).collect();
        let body_a: &'static [u8] = b"unchanged-codec-bytes";
        let body_b1: &'static [u8] = b"old-tts-weight";
        let body_b2: &'static [u8] = b"new-tts-weight-v2";
        let updated_idx = 0usize; // moss_tts_prefill.onnx

        let mut routes: Vec<(String, Vec<u8>)> = Vec::new();
        for (i, name) in mock_names.iter().enumerate() {
            let b = if i == updated_idx { body_b2.to_vec() } else { body_a.to_vec() };
            routes.push((format!("/v2/{name}"), b));
        }

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let served_paths = Arc::new(Mutex::new(Vec::<String>::new()));
        let log = Arc::clone(&served_paths);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut stream = stream;
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                let req = lines.next().and_then(|l| l.ok()).unwrap_or_default();
                let path = req.split(' ').nth(1).unwrap_or("").to_string();
                log.lock().unwrap().push(path.clone());
                if let Some((_, body)) = routes.iter().find(|(p, _)| *p == path) {
                    let head = format!(
                        "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = stream.write_all(head.as_bytes());
                    let _ = stream.write_all(body);
                } else {
                    let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
                }
            }
        });

        // Seed v1 as active installed dir
        let v1_dir = dl.pack_base.join("rev-111111111111");
        fs::create_dir_all(&v1_dir).unwrap();
        let mut v1_metas = Vec::new();
        let mut v2_specs = Vec::new();
        let mut total_v2 = 0u64;
        for (i, mf) in manifest::all_files().iter().enumerate() {
            let v1_bytes = if i == updated_idx { body_b1 } else { body_a };
            let v2_bytes = if i == updated_idx { body_b2 } else { body_a };
            fs::write(v1_dir.join(mf.path), v1_bytes).unwrap();
            v1_metas.push(InstalledFileMeta {
                path: mf.path.into(),
                size: v1_bytes.len() as u64,
                sha256: sha(v1_bytes),
                blob_id: None,
            });
            total_v2 += v2_bytes.len() as u64;
            v2_specs.push(RemoteFileSpec {
                path: mf.path.into(),
                size: v2_bytes.len() as u64,
                sha256: Some(sha(v2_bytes)),
                blob_id: None,
                url: format!("http://{addr}/v2/{}", mf.path),
                fallback_urls: Vec::new(),
                source: mf.source,
            });
        }
        fs::write(
            dl.pack_base.join("current.json"),
            serde_json::to_vec(&InstalledPack {
                repo: "test/repo".into(),
                revision: "111111111111".into(),
                dir: "rev-111111111111".into(),
                files: v1_metas,
            })
            .unwrap(),
        )
        .unwrap();

        let v2_remote = RemotePack {
            repo: "test/repo".into(),
            revision: "222222222222".into(),
            total_bytes: total_v2,
            files: v2_specs,
        };

        dl.run_remote_pack_to_dir(&v2_remote, "rev-222222222222", true)
            .await
            .unwrap();

        // Only the updated file was fetched over HTTP; the other 9 were reused locally!
        assert_eq!(served_paths.lock().unwrap().as_slice(), &["/v2/moss_tts_prefill.onnx"]);
        assert!(!v1_dir.exists());
        assert!(!models_dir.join("kokoro-v1.1-zh").exists());
        assert!(android_listen.join("silero_vad.onnx").exists());
        let cur: InstalledPack =
            serde_json::from_slice(&fs::read(dl.pack_base.join("current.json")).unwrap()).unwrap();
        assert_eq!(cur.dir, "rev-222222222222");
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn resumes_partial_download_and_verifies_sha256() {
        let body: &'static [u8] = b"0123456789abcdefghij";
        let digest = Box::leak(sha(body).into_boxed_str());
        let file = manifest::ModelFile {
            path: "tokenizer.model",
            size: body.len() as u64,
            sha256: digest,
            source: FileSource::Tts,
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
            tts_revision: manifest::DEFAULT_TTS_REVISION.into(),
        };
        dl.configure_source(&source).unwrap();
        dl.run_files(&source, &[file]).await.unwrap();

        assert_eq!(asked_range.lock().unwrap().as_deref(), Some("bytes=5-"));
        assert_eq!(fs::read(dl.root().join("tokenizer.model")).unwrap(), body);
        assert!(!part.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn falls_back_to_mirror_and_sticks_to_mirror_for_remaining_files() {
        let a: &'static [u8] = b"moss-alpha-mirror-bytes";
        let b: &'static [u8] = b"moss-beta-mirror-bytes";

        let primary_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let primary_addr = primary_listener.local_addr().unwrap();
        let primary_hits = Arc::new(Mutex::new(Vec::<String>::new()));
        let primary_log = Arc::clone(&primary_hits);
        std::thread::spawn(move || {
            for mut stream in primary_listener.incoming().flatten() {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                let req = lines.next().and_then(|l| l.ok()).unwrap_or_default();
                let path = req.split(' ').nth(1).unwrap_or("").to_string();
                primary_log.lock().unwrap().push(path);
                let _ = stream.write_all(
                    b"HTTP/1.1 503 Service Unavailable\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
                );
            }
        });

        let mirror_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mirror_addr = mirror_listener.local_addr().unwrap();
        let mirror_hits = Arc::new(Mutex::new(Vec::<String>::new()));
        let mirror_log = Arc::clone(&mirror_hits);
        std::thread::spawn(move || {
            for mut stream in mirror_listener.incoming().flatten() {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                let req = lines.next().and_then(|l| l.ok()).unwrap_or_default();
                let path = req.split(' ').nth(1).unwrap_or("").to_string();
                mirror_log.lock().unwrap().push(path.clone());
                let body = match path.as_str() {
                    "/a.bin" => a,
                    "/b.bin" => b,
                    _ => {
                        let _ = stream.write_all(
                            b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
                        );
                        continue;
                    }
                };
                let head = format!(
                    "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(body);
            }
        });

        let dir = scratch("mirror-sticky");
        let dl = Downloader::at(&dir);
        let remote = RemotePack {
            repo: "test/repo".into(),
            revision: "333333333333".into(),
            total_bytes: (a.len() + b.len()) as u64,
            files: vec![
                RemoteFileSpec {
                    path: "a.bin".into(),
                    size: a.len() as u64,
                    sha256: Some(sha(a)),
                    blob_id: None,
                    url: format!("http://{primary_addr}/a.bin"),
                    fallback_urls: vec![format!("http://{mirror_addr}/a.bin")],
                    source: FileSource::Tts,
                },
                RemoteFileSpec {
                    path: "b.bin".into(),
                    size: b.len() as u64,
                    sha256: Some(sha(b)),
                    blob_id: None,
                    url: format!("http://{primary_addr}/b.bin"),
                    fallback_urls: vec![format!("http://{mirror_addr}/b.bin")],
                    source: FileSource::Tts,
                },
            ],
        };

        dl.run_remote_pack_to_dir(&remote, "rev-333333333333", false)
            .await
            .unwrap();

        let out_dir = dl.pack_base.join("rev-333333333333");
        assert_eq!(fs::read(out_dir.join("a.bin")).unwrap(), a);
        assert_eq!(fs::read(out_dir.join("b.bin")).unwrap(), b);
        assert_eq!(*primary_hits.lock().unwrap(), vec!["/a.bin".to_string()]);
        assert_eq!(
            *mirror_hits.lock().unwrap(),
            vec!["/a.bin".to_string(), "/b.bin".to_string()]
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn rejects_html_block_page_without_corrupting_part_and_resumes_on_mirror() {
        let body: &'static [u8] = b"0123456789abcdefghij";

        let primary_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let primary_addr = primary_listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut stream in primary_listener.incoming().flatten() {
                let lines = BufReader::new(stream.try_clone().unwrap()).lines();
                for line in lines.map_while(|l| l.ok()) {
                    if line.is_empty() {
                        break;
                    }
                }
                let html = b"<html>blocked</html>";
                let head = format!(
                    "HTTP/1.1 200 OK\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    html.len()
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(html);
            }
        });

        let mirror_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mirror_addr = mirror_listener.local_addr().unwrap();
        let asked_range = Arc::new(Mutex::new(None::<String>));
        let log = Arc::clone(&asked_range);
        std::thread::spawn(move || {
            for mut stream in mirror_listener.incoming().flatten() {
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

        let dir = scratch("html-guard");
        let dl = Downloader::at(&dir);
        let out_dir = dl.pack_base.join("rev-444444444444");
        fs::create_dir_all(&out_dir).unwrap();
        let part = part_path(&out_dir.join("tokenizer.model"));
        fs::write(&part, &body[..5]).unwrap();

        let remote = RemotePack {
            repo: "test/repo".into(),
            revision: "444444444444".into(),
            total_bytes: body.len() as u64,
            files: vec![RemoteFileSpec {
                path: "tokenizer.model".into(),
                size: body.len() as u64,
                sha256: Some(sha(body)),
                blob_id: None,
                url: format!("http://{primary_addr}/tokenizer.model"),
                fallback_urls: vec![format!("http://{mirror_addr}/tokenizer.model")],
                source: FileSource::Tts,
            }],
        };

        dl.run_remote_pack_to_dir(&remote, "rev-444444444444", false)
            .await
            .unwrap();

        assert_eq!(asked_range.lock().unwrap().as_deref(), Some("bytes=5-"));
        assert_eq!(fs::read(out_dir.join("tokenizer.model")).unwrap(), body);
        assert!(!part.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn remote_update_check_falls_back_to_mirror_host() {
        let primary_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let primary_addr = primary_listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut stream in primary_listener.incoming().flatten() {
                let lines = BufReader::new(stream.try_clone().unwrap()).lines();
                for line in lines.map_while(|l| l.ok()) {
                    if line.is_empty() {
                        break;
                    }
                }
                let _ = stream.write_all(
                    b"HTTP/1.1 503 Service Unavailable\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
                );
            }
        });

        let siblings: Vec<_> = manifest::all_files()
            .iter()
            .filter(|f| f.source == FileSource::Tts)
            .map(|f| {
                serde_json::json!({
                    "rfilename": f.path,
                    "size": f.size,
                    "blobId": format!("blob-{}", f.path),
                    "lfs": if f.path.ends_with(".json") {
                        serde_json::Value::Null
                    } else {
                        serde_json::json!({ "sha256": f.sha256, "size": f.size })
                    }
                })
            })
            .collect();
        let payload = serde_json::to_vec(&serde_json::json!({
            "sha": "cccccccccccccccccccccccccccccccccccccccc",
            "siblings": siblings,
        }))
        .unwrap();

        let mirror_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mirror_addr = mirror_listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut stream in mirror_listener.incoming().flatten() {
                let lines = BufReader::new(stream.try_clone().unwrap()).lines();
                for line in lines.map_while(|l| l.ok()) {
                    if line.is_empty() {
                        break;
                    }
                }
                let head = format!(
                    "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    payload.len()
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(&payload);
            }
        });

        let source = ModelSource::default();
        let hosts = vec![format!("http://{primary_addr}"), format!("http://{mirror_addr}")];
        let (pack, used_fallback) = fetch_remote_pack_from_hosts(&source, &hosts, false)
            .await
            .unwrap();
        assert!(used_fallback);
        assert_eq!(pack.revision, "cccccccccccccccccccccccccccccccccccccccc");
        assert_eq!(pack.files.len(), manifest::all_files().len());
    }
}
