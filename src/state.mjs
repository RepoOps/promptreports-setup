// A per-user record in ~/.promptreports/, never a file in a repo and never in POLICY.md (19.9).
// It remembers what setup wrote so `undo` removes only that.
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";

export const stateFile = (home) => join(home, ".promptreports", "state.json");

export function readState(home) {
  const f = stateFile(home);
  if (!existsSync(f)) return { version: 1, writes: [], jobs: [], links: {}, lastNightly: null };
  try { return JSON.parse(readFileSync(f, "utf8")); } catch { return { version: 1, writes: [], jobs: [], links: {}, lastNightly: null }; }
}

export function writeState(home, state) {
  const f = stateFile(home);
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
  const tmp = `${f}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, f);
}
