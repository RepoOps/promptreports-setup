// Edit one key path in a JSON file and remember exactly what was written, so undo can
// remove it only while it still equals what setup wrote.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";

function load(file) {
  if (!existsSync(file)) return {};
  const j = JSON.parse(readFileSync(file, "utf8"));
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error(`${file} is not a JSON object`);
  return j;
}
function parentOf(obj, path, create) {
  let o = obj;
  for (const k of path.slice(0, -1)) {
    if (o[k] == null) { if (!create) return null; o[k] = {}; }
    if (typeof o[k] !== "object") return null;
    o = o[k];
  }
  return o;
}

export function currentValue(file, path) {
  try { const p = parentOf(load(file), path, false); return p ? p[path.at(-1)] : undefined; } catch { return undefined; }
}

/** Returns a write record, or null when the value is already there (a second run changes nothing). */
export function setKey(file, path, value) {
  const j = load(file);
  const p = parentOf(j, path, true);
  if (!p) throw new Error(`cannot set ${path.join(".")} in ${file}`);
  const k = path.at(-1);
  if (isDeepStrictEqual(p[k], value)) return null;
  const had = Object.hasOwn(p, k);
  const before = p[k];
  p[k] = value;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(j, null, 2)}\n`);
  return { kind: "json-key", file, path, value, had, before };
}

/** Undo one write. A value the person changed since is left alone. */
export function undoKey(rec) {
  if (!existsSync(rec.file)) return "gone";
  const j = load(rec.file);
  const p = parentOf(j, rec.path, false);
  const k = rec.path.at(-1);
  if (!p || !isDeepStrictEqual(p[k], rec.value)) return "changed by you, left alone";
  if (rec.had) p[k] = rec.before; else delete p[k];
  writeFileSync(rec.file, `${JSON.stringify(j, null, 2)}\n`);
  return "removed";
}
