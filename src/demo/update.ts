// The desktop self-update in the demo (docs/platform/726, docs/76): with
// `?update=1` the app runs as v0.29.2, the updater finds v0.30.3, the release
// notes come from releases.json (real bodies), and Update plays a download of
// a few seconds before a fake install. The relaunch is a no-op, so the pill
// stays on "Updating…" at the end. The real runner and dialog do all the rest.

import { handleCommand } from "./host";
import releases from "./releases.json";

const RUNNING = "0.29.2";
const NEWER = "0.30.3";
const TOTAL_BYTES = Math.round(18.4 * 1024 * 1024);
const DOWNLOAD_MS = 8000;
const TICK_MS = 100;
const RELEASES_HOSTS = ["https://downloads.readwithlumen.com/", "https://api.github.com/"];

export function wantsDemoUpdate(search: string): boolean {
  return new URLSearchParams(search).get("update") === "1";
}

type ChannelLike = { onmessage: (message: unknown) => void };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function installDemoUpdate(): Promise<void> {
  handleCommand("plugin:app|version", () => RUNNING);
  handleCommand("plugin:updater|check", () => ({
    rid: 9001,
    currentVersion: RUNNING,
    version: NEWER,
    date: null,
    body: "",
    rawJson: {},
  }));
  handleCommand("plugin:updater|download", async (args) => {
    const channel = args.onEvent as ChannelLike;
    channel.onmessage({ event: "Started", data: { contentLength: TOTAL_BYTES } });
    const ticks = DOWNLOAD_MS / TICK_MS;
    const chunk = Math.ceil(TOTAL_BYTES / ticks);
    for (let sent = 0; sent < TOTAL_BYTES; sent += chunk) {
      await wait(TICK_MS);
      channel.onmessage({ event: "Progress", data: { chunkLength: Math.min(chunk, TOTAL_BYTES - sent) } });
    }
    channel.onmessage({ event: "Finished" });
    return 9002;
  });
  handleCommand("plugin:updater|install", () => wait(1500).then(() => null));
  handleCommand("plugin:process|restart", () => {
    console.info("[demo] the update would relaunch the app here");
    return null;
  });

  // The release notes request, answered through the http plugin's three steps
  // (fetch, send, read the body in chunks ending with a 1 byte).
  const body = new TextEncoder().encode(JSON.stringify(releases));
  let read = false;
  handleCommand("plugin:http|fetch", (args) => {
    const url = String((args.clientConfig as { url?: string } | undefined)?.url ?? "");
    if (!RELEASES_HOSTS.some((host) => url.startsWith(host))) throw "demo: the network is off";
    read = false;
    return 1;
  });
  handleCommand("plugin:http|fetch_send", () => ({
    status: 200,
    statusText: "OK",
    url: `${RELEASES_HOSTS[0]}releases.json`,
    headers: [["content-type", "application/json"]],
    rid: 2,
  }));
  handleCommand("plugin:http|fetch_read_body", () => {
    if (read) return new Uint8Array([1]).buffer;
    read = true;
    const out = new Uint8Array(body.length + 1);
    out.set(body);
    return out.buffer;
  });

  const { appUpdate } = await import("../platform/app/updater");
  // Not awaited: the host answers only once the scenario has loaded, which is
  // after this returns.
  void appUpdate.checkNow();
}
