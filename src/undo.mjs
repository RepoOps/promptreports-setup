// `promptreports undo` removes only what setup wrote and leaves an entry the person changed.
import { existsSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { readState, writeState } from "./state.mjs";
import { undoKey } from "./jsonfile.mjs";

export function undo({ home, out = console.log, runCommand = (c) => spawnSync(c[0], c.slice(1), { stdio: "ignore" }) }) {
  const state = readState(home);
  const left = [];
  for (const j of state.jobs) { try { runCommand(j.remove); out(`removed job ${j.name}`); } catch { left.push(j); } }
  for (const w of [...state.writes].reverse()) {
    if (w.kind === "json-key") { out(`${w.file} ${w.path.join(".")}: ${undoKey(w)}`); }
    else if (w.kind === "file" && existsSync(w.file)) { unlinkSync(w.file); out(`removed ${w.file}`); }
    else if (w.kind === "engine") out(`${w.repo}: hooks and lessons blocks stay; remove them with \`repoops adopt --undo\``);
  }
  writeState(home, { version: 1, writes: [], jobs: left, links: {}, lastNightly: null });
}
