// 19.11: for each assistant found, add the one family MCP server and register the
// assistant as an agent. Exactly one MCP entry per assistant, never one per product.
// The entry holds a URL only: the assistant signs in to the family server itself with
// OAuth, so no key is written to any config file.
import { join } from "node:path";
import { FAMILY_MCP_URL } from "./family.mjs";
import { currentValue } from "./jsonfile.mjs";

export const ENTRY_NAME = "promptreports";
export const ENTRY = Object.freeze({ type: "http", url: FAMILY_MCP_URL });
const PER_PRODUCT = /(^|\.)(mcp\.)?(repoops|contextfile|commitops|promptcompute|aisourceoftruth|salesascode)\.(ai|com)/i;

/** The config file each assistant reads, or null when it has no local file setup can edit. */
export function configFor(tool, home) {
  switch (tool) {
    case "Claude Code": return { file: join(home, ".claude.json"), path: ["mcpServers", ENTRY_NAME] };
    case "Cursor": return { file: join(home, ".cursor", "mcp.json"), path: ["mcpServers", ENTRY_NAME] };
    default: return null; // Codex (TOML), Copilot and Devin: shown in the plan as "add by hand"
  }
}

export function assistantSteps({ tools, home }) {
  return tools.map((tool) => {
    const cfg = configFor(tool, home);
    if (!cfg) return { tool, file: null, action: "none", note: `${tool}: no file setup can edit safely; connect ${FAMILY_MCP_URL} in its settings` };
    const have = currentValue(cfg.file, cfg.path);
    return { tool, ...cfg, action: have && JSON.stringify(have) === JSON.stringify(ENTRY) ? "present" : "add" };
  });
}

/** Per-product MCP entries already on the machine. Setup does not remove them; it says they are extra doors. */
export function extraDoors(mcp) {
  return mcp.filter((m) => m.url && PER_PRODUCT.test(new URL(m.url, "https://x").host) && !m.url.startsWith(FAMILY_MCP_URL));
}
