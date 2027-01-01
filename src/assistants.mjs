// 19.11 and wp-201 44.50: for each assistant found, the local signing server as its one
// promptreports entry, and one agent of its own. The entry is a local command: it holds no key.
import { FAMILY_MCP_URL } from "./family.mjs";
import { targets } from "./clients.mjs";
import { readRecord } from "./systems.mjs";
import { currentValue } from "./jsonfile.mjs";

const SYSTEMS = { "Claude Code": "claude-code", Codex: "codex", Cursor: "cursor", Copilot: "copilot", "Factory Droid": "droid" };
const PER_PRODUCT = /(^|\.)(mcp\.)?(repoops|contextfile|commitops|promptcompute|aisourceoftruth|salesascode)\.(ai|com)/i;

/** The user level config of one assistant, or null when setup cannot edit it. */
export function configFor(tool, home) {
  return SYSTEMS[tool] ? targets(SYSTEMS[tool], { home, cwd: home })[0] : null;
}

export function assistantSteps({ tools, home }) {
  return tools.map((tool) => {
    const cfg = configFor(tool, home);
    if (!cfg) return { tool, file: null, action: "none", note: `${tool}: no file setup can edit safely; for an MCP client of your own run promptreports setup --assistant <name>` };
    const system = SYSTEMS[tool];
    const have = cfg.format === "json" ? currentValue(cfg.file, cfg.path) : undefined;
    const done = Boolean(have?.command && have.args?.includes("--system") && readRecord(home, system)?.grants?.length);
    return { tool, system, ...cfg, action: done ? "present" : "add" };
  });
}

/** Per-product MCP entries already on the machine. Setup does not remove them; it says they are extra doors. */
export function extraDoors(mcp) {
  return mcp.filter((m) => m.url && PER_PRODUCT.test(new URL(m.url, "https://x").host) && !m.url.startsWith(FAMILY_MCP_URL));
}
