// One record per outside system (wp-201 44.50): its agent, key id, version and product grants.
// The record holds ids only. The private key is in the key store, never here.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const SYSTEM_NAME = /^[a-z][a-z0-9-]{1,30}$/;

export function checkSystem(name) {
  if (!SYSTEM_NAME.test(name || "")) throw Object.assign(new Error("name the system in lower case letters, digits and dashes, such as droid or claude-code"), { code: "REFUSED" });
  return name;
}

export const keyAccount = (system) => `agent-${checkSystem(system)}`;
const dir = (home) => join(home, ".promptreports", "agents");
export const recordFile = (home, system) => join(dir(home), `${checkSystem(system)}.json`);

export function readRecord(home, system) {
  const f = recordFile(home, system);
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, "utf8")); } catch { throw new Error(`${f} is not readable; remove it and run setup again`); }
}

export function writeRecord(home, system, record) {
  const f = recordFile(home, system);
  mkdirSync(dirname(f), { recursive: true, mode: 0o700 });
  writeFileSync(`${f}.tmp`, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${f}.tmp`, f);
}

export const removeRecord = (home, system) => rmSync(recordFile(home, system), { force: true });

export function listSystems(home) {
  if (!existsSync(dir(home))) return [];
  return readdirSync(dir(home)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).filter((n) => SYSTEM_NAME.test(n));
}
