// Command line of scripts/demo-pack/pack.ts.

export interface SideArg {
  label: string;
  /** A checkout's path, or a git ref of this repo. */
  source: string;
  note: string;
}

export interface PackArgs {
  sides: SideArg[];
  scenario: string;
  title: string;
  out: string;
}

export const USAGE = `usage: bun scripts/demo-pack/pack.ts --side "Before=<path|ref>" --side "After=<path|ref>" --out <file.html>
  [--note "Before=<one line under the label>"] [--scenario lumen-voice] [--title "<page title>"]`;

const split = (flag: string, v: string): [string, string] => {
  const at = v.indexOf("=");
  if (at <= 0 || at === v.length - 1) throw new Error(`${flag} wants "Label=value", got "${v}"`);
  return [v.slice(0, at).trim(), v.slice(at + 1).trim()];
};

export function parseArgs(argv: string[]): PackArgs {
  const sides: SideArg[] = [];
  const notes = new Map<string, string>();
  let scenario = "lumen-voice";
  let title = "Reading Partner · 对比";
  let out = "";
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === "--side") {
      const [label, source] = split(flag, value());
      sides.push({ label, source, note: "" });
    } else if (flag === "--note") {
      const [label, note] = split(flag, value());
      notes.set(label, note);
    } else if (flag === "--scenario") scenario = value();
    else if (flag === "--title") title = value();
    else if (flag === "--out") out = value();
    else throw new Error(`unknown argument ${flag}\n${USAGE}`);
  }
  if (sides.length < 2) throw new Error(`at least two --side are needed\n${USAGE}`);
  if (!out) throw new Error(`--out is needed\n${USAGE}`);
  const labels = new Set(sides.map((s) => s.label));
  if (labels.size !== sides.length) throw new Error("side labels must differ");
  for (const label of notes.keys()) if (!labels.has(label)) throw new Error(`--note for unknown side "${label}"`);
  for (const s of sides) s.note = notes.get(s.label) ?? "";
  return { sides, scenario, title, out };
}
