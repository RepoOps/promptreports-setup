// `promptreports undo` removes only what setup wrote and leaves an entry the person changed.
// `undo --assistant <name>` removes only that system's entry, key and record.
import { existsSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { readState, writeState } from "./state.mjs";
import { undoKey } from "./jsonfile.mjs";
import { undoBlock } from "./clients.mjs";
import { keyStore } from "./keystore.mjs";
import { checkSystem, keyAccount, listSystems, readRecord, removeRecord } from "./systems.mjs";

function undoWrite(w, out) {
  if (w.kind === "json-key") { out(`${w.file} ${w.path.join(".")}: ${undoKey(w)}`); }
  else if (w.kind === "toml-block") { out(`${w.file} mcp_servers.promptreports: ${undoBlock(w)}`); }
  else if (w.kind === "file" && existsSync(w.file)) { unlinkSync(w.file); out(`removed ${w.file}`); }
  else if (w.kind === "engine") out(`${w.repo}: hooks and lessons blocks stay; remove them with \`repoops adopt --undo\``);
}

function forgetSystem(system, { home, out, env, platform, exec }) {
  const record = readRecord(home, system);
  if (!record) return;
  if (record.key_store) {
    try {
      keyStore(record.key_store, { home, env, platform, exec }).delete(keyAccount(system));
      out(`removed the key of ${system} from the key store`);
    } catch (e) {
      out(`the key of ${system} was not removed: ${e.message}`);
    }
  }
  removeRecord(home, system);
  if (record.agent_id) out(`${record.agent_id} is still registered: revoke it on its page in promptcompute.`);
}

export function undo({ home, system, out = console.log, runCommand = (c) => spawnSync(c[0], c.slice(1), { stdio: "ignore" }), env = process.env, platform = process.platform, exec }) {
  const state = readState(home);
  const store = { home, out, env, platform, exec };
  if (system) {
    checkSystem(system);
    for (const w of [...state.writes].reverse()) if (w.system === system) undoWrite(w, out);
    writeState(home, { ...state, writes: state.writes.filter((w) => w.system !== system) });
    forgetSystem(system, store);
    return;
  }
  const left = [];
  for (const j of state.jobs) { try { runCommand(j.remove); out(`removed job ${j.name}`); } catch { left.push(j); } }
  for (const w of [...state.writes].reverse()) undoWrite(w, out);
  for (const s of listSystems(home)) forgetSystem(s, store);
  writeState(home, { version: 1, writes: [], jobs: left, links: {}, lastNightly: null });
}
