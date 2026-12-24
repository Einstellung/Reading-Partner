// Publish GitHub Release assets and updater/notes manifests to Cloudflare R2
// (https://downloads.readwithlumen.com). Runs in .github/workflows/release.yml
// after the desktop and Android jobs have attached their artifacts.
//
// Pure helpers are exported for unit tests; main() runs only when invoked
// directly (`bun scripts/publish-r2.ts`).

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export interface ReleaseAsset {
  id: number;
  name: string;
}

export interface GitHubReleaseItem {
  tag_name: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
  assets?: ReleaseAsset[];
}

export interface PickedAssets {
  macosDmg: ReleaseAsset | null;
  macosTar: ReleaseAsset | null;
  macosSig: ReleaseAsset | null;
  winExe: ReleaseAsset | null;
  winSig: ReleaseAsset | null;
  androidApk: ReleaseAsset | null;
}

export function pickReleaseAssets(assets: readonly ReleaseAsset[]): PickedAssets {
  const find = (re: RegExp) => assets.find((a) => re.test(a.name)) ?? null;
  return {
    macosDmg: find(/_aarch64\.dmg$/),
    macosTar: find(/_aarch64\.app\.tar\.gz$/),
    macosSig: find(/_aarch64\.app\.tar\.gz\.sig$/),
    winExe: find(/_x64-setup\.exe$/),
    winSig: find(/_x64-setup\.exe\.sig$/),
    androidApk: find(/-android-arm64\.apk$/),
  };
}

export interface LatestJsonInput {
  tag: string;
  notes?: string | null;
  pubDate: string;
  publicBase: string;
  macosTarName: string | null;
  macosSig: string | null;
  winExeName: string | null;
  winSig: string | null;
}

export interface LatestJson {
  version: string;
  notes: string;
  pub_date: string;
  platforms: {
    "windows-x86_64": { signature: string; url: string };
    "windows-x86_64-nsis": { signature: string; url: string };
    "darwin-aarch64": { signature: string; url: string };
    "darwin-aarch64-app": { signature: string; url: string };
  };
}

export function buildR2LatestJson(input: LatestJsonInput): LatestJson {
  if (!input.macosTarName || !input.macosSig?.trim()) {
    throw new Error("Missing macOS updater bundle or signature for latest.json");
  }
  if (!input.winExeName || !input.winSig?.trim()) {
    throw new Error("Missing Windows updater installer or signature for latest.json");
  }
  const base = input.publicBase.replace(/\/+$/, "");
  const macos = {
    signature: input.macosSig.trim(),
    url: `${base}/${input.tag}/${input.macosTarName}`,
  };
  const windows = {
    signature: input.winSig.trim(),
    url: `${base}/${input.tag}/${input.winExeName}`,
  };
  return {
    version: input.tag.replace(/^v/, ""),
    notes: input.notes ?? "",
    pub_date: input.pubDate,
    platforms: {
      "windows-x86_64": windows,
      "windows-x86_64-nsis": windows,
      "darwin-aarch64": macos,
      "darwin-aarch64-app": macos,
    },
  };
}

export interface SlimRelease {
  tag_name: string;
  body: string;
  draft: false;
  prerelease: false;
  published_at: string | null;
}

export function buildSlimReleasesJson(releases: readonly GitHubReleaseItem[]): SlimRelease[] {
  return releases
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => ({
      tag_name: r.tag_name,
      body: r.body ?? "",
      draft: false as const,
      prerelease: false as const,
      published_at: r.published_at ?? null,
    }));
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function githubJson<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "Lumen-Release-Publisher",
    },
  });
  if (!res.ok) throw new Error(`GitHub API ${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

// Two-step download: GitHub API returns a 302 to a signed storage URL, and
// sending Authorization on the redirected request fails on S3/Azure backends.
async function downloadReleaseAsset(
  repo: string,
  asset: ReleaseAsset,
  token: string,
  destPath: string,
): Promise<void> {
  const apiUrl = `https://api.github.com/repos/${repo}/releases/assets/${asset.id}`;
  const first = await fetch(apiUrl, {
    headers: {
      Accept: "application/octet-stream",
      Authorization: `Bearer ${token}`,
      "User-Agent": "Lumen-Release-Publisher",
    },
    redirect: "manual",
  });
  let bodyRes: Response;
  if (first.status >= 300 && first.status < 400) {
    const location = first.headers.get("location");
    if (!location) throw new Error(`Missing redirect location for asset ${asset.name}`);
    bodyRes = await fetch(location, {
      headers: { "User-Agent": "Lumen-Release-Publisher" },
    });
  } else {
    bodyRes = first;
  }
  if (!bodyRes.ok) throw new Error(`Failed downloading asset ${asset.name}: HTTP ${bodyRes.status}`);
  const bytes = new Uint8Array(await bodyRes.arrayBuffer());
  writeFileSync(destPath, bytes);
  console.log(`Downloaded ${asset.name} (${(bytes.byteLength / (1024 * 1024)).toFixed(1)} MB)`);
}

function uploadToR2(
  localPath: string,
  bucket: string,
  key: string,
  opts: { endpoint: string; accessKeyId: string; secretAccessKey: string; cacheControl: string; contentType?: string; contentDisposition?: string },
): void {
  const args = [
    "s3",
    "cp",
    localPath,
    `s3://${bucket}/${key}`,
    "--endpoint-url",
    opts.endpoint,
    "--cache-control",
    opts.cacheControl,
    "--no-progress",
  ];
  if (opts.contentType) args.push("--content-type", opts.contentType);
  if (opts.contentDisposition) args.push("--content-disposition", opts.contentDisposition);
  const res = spawnSync("aws", args, {
    stdio: "inherit",
    env: {
      ...process.env,
      AWS_ACCESS_KEY_ID: opts.accessKeyId,
      AWS_SECRET_ACCESS_KEY: opts.secretAccessKey,
      AWS_DEFAULT_REGION: "auto",
      // Required for Cloudflare R2 compatibility with AWS CLI v2.23+
      AWS_REQUEST_CHECKSUM_CALCULATION: "when_required",
      AWS_RESPONSE_CHECKSUM_VALIDATION: "when_required",
    },
  });
  if (res.status !== 0) {
    throw new Error(`aws s3 cp failed for ${key} (exit ${res.status ?? "unknown"})`);
  }
  console.log(`Uploaded s3://${bucket}/${key}`);
}

async function verifyPublicManifests(publicBase: string, tag: string): Promise<void> {
  const base = publicBase.replace(/\/+$/, "");
  const expectedVersion = tag.replace(/^v/, "");
  const bust = Date.now();

  const latestRes = await fetch(`${base}/latest.json?t=${bust}`, {
    headers: { "User-Agent": "Lumen-Release-Publisher" },
  });
  if (!latestRes.ok) throw new Error(`Verify latest.json failed: HTTP ${latestRes.status}`);
  const latest = (await latestRes.json()) as Partial<LatestJson>;
  if (latest.version !== expectedVersion) {
    throw new Error(`Verify latest.json version mismatch: got ${latest.version}, expected ${expectedVersion}`);
  }
  if (!latest.platforms?.["darwin-aarch64-app"]?.url || !latest.platforms?.["windows-x86_64-nsis"]?.url) {
    throw new Error("Verify latest.json missing expected platform entries");
  }

  const releasesRes = await fetch(`${base}/releases.json?t=${bust}`, {
    headers: { "User-Agent": "Lumen-Release-Publisher" },
  });
  if (!releasesRes.ok) throw new Error(`Verify releases.json failed: HTTP ${releasesRes.status}`);
  const releases = await releasesRes.json();
  if (!Array.isArray(releases)) {
    throw new Error("Verify releases.json did not return an array");
  }
  console.log(`Verified ${base}/latest.json (v${latest.version}) and ${base}/releases.json (${releases.length} releases)`);
}

async function main(): Promise<void> {
  const tag = requiredEnv("TAG");
  const token = requiredEnv("GITHUB_TOKEN");
  const repo = requiredEnv("GITHUB_REPOSITORY");
  const endpoint = requiredEnv("R2_ENDPOINT");
  const bucket = requiredEnv("R2_BUCKET");
  const accessKeyId = requiredEnv("R2_ACCESS_KEY_ID");
  const secretAccessKey = requiredEnv("R2_SECRET_ACCESS_KEY");
  const publicBase = (process.env.R2_PUBLIC_BASE?.trim() || "https://downloads.readwithlumen.com").replace(/\/+$/, "");

  const release = await githubJson<GitHubReleaseItem>(
    `https://api.github.com/repos/${repo}/releases/tags/${tag}`,
    token,
  );
  const allReleases = await githubJson<GitHubReleaseItem[]>(
    `https://api.github.com/repos/${repo}/releases?per_page=100`,
    token,
  );

  const picked = pickReleaseAssets(release.assets ?? []);
  const toDownload = [
    picked.macosDmg,
    picked.macosTar,
    picked.macosSig,
    picked.winExe,
    picked.winSig,
    picked.androidApk,
  ].filter((a): a is ReleaseAsset => a !== null);

  const dir = mkdtempSync(join(tmpdir(), "lumen-r2-"));
  try {
    for (const asset of toDownload) {
      await downloadReleaseAsset(repo, asset, token, join(dir, asset.name));
    }

    const macosSig = picked.macosSig ? readFileSync(join(dir, picked.macosSig.name), "utf8") : null;
    const winSig = picked.winSig ? readFileSync(join(dir, picked.winSig.name), "utf8") : null;

    const latestJson = buildR2LatestJson({
      tag,
      notes: release.body ?? "",
      pubDate: release.published_at ?? new Date().toISOString(),
      publicBase,
      macosTarName: picked.macosTar?.name ?? null,
      macosSig,
      winExeName: picked.winExe?.name ?? null,
      winSig,
    });
    const slimReleases = buildSlimReleasesJson(allReleases);

    const latestPath = join(dir, "latest.json");
    const releasesPath = join(dir, "releases.json");
    writeFileSync(latestPath, `${JSON.stringify(latestJson, null, 2)}\n`);
    writeFileSync(releasesPath, `${JSON.stringify(slimReleases, null, 2)}\n`);

    const common = { endpoint, accessKeyId, secretAccessKey };

    for (const asset of toDownload) {
      uploadToR2(join(dir, asset.name), bucket, `${tag}/${asset.name}`, {
        ...common,
        cacheControl: "public, max-age=31536000, immutable",
      });
    }

    if (picked.macosDmg) {
      uploadToR2(join(dir, picked.macosDmg.name), bucket, "latest/Lumen-macOS.dmg", {
        ...common,
        cacheControl: "public, max-age=300",
        contentDisposition: 'attachment; filename="Lumen-macOS.dmg"',
      });
    }
    if (picked.winExe) {
      uploadToR2(join(dir, picked.winExe.name), bucket, "latest/Lumen-Windows.exe", {
        ...common,
        cacheControl: "public, max-age=300",
        contentDisposition: 'attachment; filename="Lumen-Windows.exe"',
      });
    }
    if (picked.androidApk) {
      uploadToR2(join(dir, picked.androidApk.name), bucket, "latest/Lumen-Android.apk", {
        ...common,
        cacheControl: "public, max-age=300",
        contentDisposition: 'attachment; filename="Lumen-Android.apk"',
      });
    }

    uploadToR2(latestPath, bucket, "latest.json", {
      ...common,
      cacheControl: "public, max-age=60",
      contentType: "application/json",
    });
    uploadToR2(releasesPath, bucket, "releases.json", {
      ...common,
      cacheControl: "public, max-age=60",
      contentType: "application/json",
    });

    await verifyPublicManifests(publicBase, tag);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await main();
}
