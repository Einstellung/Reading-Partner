import { describe, expect, test } from "bun:test";
import {
  buildR2LatestJson,
  buildSlimReleasesJson,
  pickReleaseAssets,
  type ReleaseAsset,
} from "../../scripts/publish-r2";

const ASSETS: ReleaseAsset[] = [
  { id: 1, name: "latest.json" },
  { id: 2, name: "Reading.Partner_0.31.10_aarch64.dmg" },
  { id: 3, name: "Reading.Partner_aarch64.app.tar.gz" },
  { id: 4, name: "Reading.Partner_aarch64.app.tar.gz.sig" },
  { id: 5, name: "Reading.Partner_0.31.10_x64-setup.exe" },
  { id: 6, name: "Reading.Partner_0.31.10_x64-setup.exe.sig" },
  { id: 7, name: "reading-partner-0.31.10-android-arm64.apk" },
];

describe("pickReleaseAssets", () => {
  test("finds every desktop, updater, and Android release asset", () => {
    expect(pickReleaseAssets(ASSETS)).toEqual({
      macosDmg: { id: 2, name: "Reading.Partner_0.31.10_aarch64.dmg" },
      macosTar: { id: 3, name: "Reading.Partner_aarch64.app.tar.gz" },
      macosSig: { id: 4, name: "Reading.Partner_aarch64.app.tar.gz.sig" },
      winExe: { id: 5, name: "Reading.Partner_0.31.10_x64-setup.exe" },
      winSig: { id: 6, name: "Reading.Partner_0.31.10_x64-setup.exe.sig" },
      androidApk: { id: 7, name: "reading-partner-0.31.10-android-arm64.apk" },
    });
  });
});

describe("buildR2LatestJson", () => {
  test("builds all four platform keys pointing at R2 with trimmed signatures", () => {
    const out = buildR2LatestJson({
      tag: "v0.31.10",
      notes: "R2 release",
      pubDate: "2026-12-24T00:00:00.000Z",
      publicBase: "https://downloads.readwithlumen.com/",
      macosTarName: "Reading.Partner_aarch64.app.tar.gz",
      macosSig: "  mac-sig\n",
      winExeName: "Reading.Partner_0.31.10_x64-setup.exe",
      winSig: "win-sig\r\n",
    });
    expect(out).toEqual({
      version: "0.31.10",
      notes: "R2 release",
      pub_date: "2026-12-24T00:00:00.000Z",
      platforms: {
        "windows-x86_64": {
          signature: "win-sig",
          url: "https://downloads.readwithlumen.com/v0.31.10/Reading.Partner_0.31.10_x64-setup.exe",
        },
        "windows-x86_64-nsis": {
          signature: "win-sig",
          url: "https://downloads.readwithlumen.com/v0.31.10/Reading.Partner_0.31.10_x64-setup.exe",
        },
        "darwin-aarch64": {
          signature: "mac-sig",
          url: "https://downloads.readwithlumen.com/v0.31.10/Reading.Partner_aarch64.app.tar.gz",
        },
        "darwin-aarch64-app": {
          signature: "mac-sig",
          url: "https://downloads.readwithlumen.com/v0.31.10/Reading.Partner_aarch64.app.tar.gz",
        },
      },
    });
  });

  test("throws if either desktop platform bundle or signature is missing", () => {
    expect(() =>
      buildR2LatestJson({
        tag: "v0.31.10",
        pubDate: "2026-12-24T00:00:00.000Z",
        publicBase: "https://downloads.readwithlumen.com",
        macosTarName: "Reading.Partner_aarch64.app.tar.gz",
        macosSig: "   ",
        winExeName: "Reading.Partner_0.31.10_x64-setup.exe",
        winSig: "win-sig",
      }),
    ).toThrow("macOS");

    expect(() =>
      buildR2LatestJson({
        tag: "v0.31.10",
        pubDate: "2026-12-24T00:00:00.000Z",
        publicBase: "https://downloads.readwithlumen.com",
        macosTarName: "Reading.Partner_aarch64.app.tar.gz",
        macosSig: "mac-sig",
        winExeName: null,
        winSig: "win-sig",
      }),
    ).toThrow("Windows");
  });
});

describe("buildSlimReleasesJson", () => {
  test("drops drafts and prereleases and keeps only release-notes fields", () => {
    const out = buildSlimReleasesJson([
      {
        tag_name: "v0.31.10",
        body: "Release notes",
        draft: false,
        prerelease: false,
        published_at: "2026-12-24T00:00:00Z",
        assets: ASSETS,
      },
      { tag_name: "v0.31.11", body: "draft", draft: true, prerelease: false },
      { tag_name: "v0.31.12-beta", body: "beta", draft: false, prerelease: true },
    ]);
    expect(out).toEqual([
      {
        tag_name: "v0.31.10",
        body: "Release notes",
        draft: false,
        prerelease: false,
        published_at: "2026-12-24T00:00:00Z",
      },
    ]);
  });
});
