// Name-only discovery (19.4). It lists the AI tools, local repos, MCP servers and the
// services each env file names. It never keeps a value: a line is cut at the first
// equals sign before anything is stored. Links are skipped, no program is run, and
// depth, file count and time are limited, as in `policyascode scan`.
import { lstatSync, readdirSync, readFileSync, existsSync, openSync, readSync, closeSync } from "node:fs";
import { join } from "node:path";
import { safeText } from "./safe.mjs";
import { serviceForKey } from "./services.mjs";

export const LIMITS = Object.freeze({ depth: 3, repos: 200, envFiles: 400, bytes: 256 * 1024, ms: 8000 });
const ENV_FILE = /^\.env(\..+)?$|^.*\.env$|^\.?secrets?\.env$/i;
const SKIP_DIR = new Set(["node_modules", ".git", "dist", "build", ".next", "target", "vendor", "Library", "AppData", "Windows"]);
const KEY_NAME = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
const EXAMPLE = /\.(example|sample|template)$/i;

const AI_TOOLS = [
  ["Claude Code", ".claude"],
  ["Codex", ".codex"],
  ["Cursor", ".cursor"],
  ["Copilot", ".config/github-copilot"],
  ["Devin", ".devin"],
  ["Factory Droid", ".factory"],
];

function isLink(p) {
  try { return lstatSync(p).isSymbolicLink(); } catch { return true; }
}

/** Read only key names from one env file. Returns { names, skipped } and drops every value. */
export function envKeyNames(file) {
  let st;
  try { st = lstatSync(file); } catch { return { names: [], skipped: "unreadable" }; }
  if (st.isSymbolicLink()) return { names: [], skipped: "link" };
  if (!st.isFile()) return { names: [], skipped: "not a file" };
  const fd = openSync(file, "r");
  let text;
  try {
    const buf = Buffer.alloc(Math.min(st.size, LIMITS.bytes));
    readSync(fd, buf, 0, buf.length, 0);
    text = buf.toString("utf8");
  } finally { closeSync(fd); }
  const names = [];
  for (const line of text.split(/\r?\n/)) {
    const m = KEY_NAME.exec(line);
    if (m) names.push(m[1]);
  }
  text = null;
  return { names: [...new Set(names)], skipped: null };
}

export function mcpServerNames(home, cwdRoots = []) {
  const found = [];
  const files = [join(home, ".claude.json"), join(home, ".cursor", "mcp.json"), ...cwdRoots.map((r) => join(r, ".mcp.json"))];
  for (const f of files) {
    if (!existsSync(f) || isLink(f)) continue;
    try {
      const j = JSON.parse(readFileSync(f, "utf8"));
      const servers = j.mcpServers || {};
      for (const [name, v] of Object.entries(servers)) found.push({ name: safeText(name, 60), url: typeof v?.url === "string" ? safeText(v.url.replace(/[?#].*$/, ""), 100) : null, file: f });
      for (const v of Object.values(j.projects || {})) for (const [name, s] of Object.entries(v?.mcpServers || {})) found.push({ name: safeText(name, 60), url: typeof s?.url === "string" ? safeText(s.url.replace(/[?#].*$/, ""), 100) : null, file: f });
    } catch { /* unreadable config: skip */ }
  }
  return found;
}

export function discover({ home, roots = [], services = [], now = Date.now } = {}) {
  const t0 = now();
  const out = { tools: [], repos: [], mcp: mcpServerNames(home, roots), envFiles: [], truncated: false };
  for (const [name, rel] of AI_TOOLS) if (existsSync(join(home, rel)) && !isLink(join(home, rel))) out.tools.push(name);
  let envCount = 0;
  const walk = (dir, depth) => {
    if (now() - t0 > LIMITS.ms || out.repos.length >= LIMITS.repos) { out.truncated = true; return; }
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const isRepo = entries.some((e) => e.name === ".git");
    if (isRepo) out.repos.push({ name: safeText(dir.split(/[\\/]/).pop(), 80), path: dir });
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isFile() && ENV_FILE.test(e.name) && !EXAMPLE.test(e.name)) {
        if (envCount++ >= LIMITS.envFiles) { out.truncated = true; continue; }
        const { names, skipped } = envKeyNames(p);
        const hits = new Map();
        for (const n of names) {
          const s = serviceForKey(n, services);
          if (s) hits.set(s.id, { service: s.id, keys: [...(hits.get(s.id)?.keys || []), n] });
        }
        out.envFiles.push({ file: p, label: safeText(e.name, 60), repo: safeText(dir.split(/[\\/]/).pop(), 80), skipped, keyCount: names.length, services: [...hits.values()] });
      } else if (e.isDirectory() && depth < LIMITS.depth && !SKIP_DIR.has(e.name) && !e.name.startsWith(".")) {
        if (isRepo && depth > 0 && !["packages", "apps", "services"].includes(e.name)) continue;
        walk(p, depth + 1);
      }
    }
  };
  for (const r of roots) if (!isLink(r)) walk(r, 0);
  return out;
}
