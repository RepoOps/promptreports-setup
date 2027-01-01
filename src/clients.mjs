// Where each client reads its MCP servers, and the entry setup writes there: a local command and
// its arguments. No key, token or grant id is ever part of an entry.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { currentValue, setKey } from "./jsonfile.mjs";

export const ENTRY_NAME = "promptreports";
export const CLIENTS = ["claude-code", "codex", "cursor", "copilot", "droid"];

const user = (file) => ({ file, scope: "user", reach: "every project of this user on this machine" });
const project = (file) => ({ file, scope: "project", reach: "this project only; the file may be committed and shared, and holds no key" });

/** The config files a client can take, or [] when setup only prints the entry. */
export function targets(client, { home, cwd }) {
  const json = (key) => (t) => ({ ...t, format: "json", path: [key, ENTRY_NAME] });
  switch (client) {
    case "droid": return [user(join(home, ".factory", "mcp.json")), project(join(cwd, ".factory", "mcp.json"))].map(json("mcpServers"));
    case "claude-code": return [user(join(home, ".claude.json")), project(join(cwd, ".mcp.json"))].map(json("mcpServers"));
    case "cursor": return [user(join(home, ".cursor", "mcp.json")), project(join(cwd, ".cursor", "mcp.json"))].map(json("mcpServers"));
    case "copilot": return [json("mcpServers")(user(join(home, ".copilot", "mcp-config.json"))), json("servers")(project(join(cwd, ".vscode", "mcp.json")))];
    case "codex": return [{ ...user(join(home, ".codex", "config.toml")), format: "toml", path: ["mcp_servers", ENTRY_NAME] }];
    default: return [];
  }
}

const BIN = fileURLToPath(new URL("../bin/promptreports.mjs", import.meta.url));
const version = () => JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

/** How the client starts the server: this checkout when run from source, else the pinned release through npx. */
export function serverCommand(system, { platform = process.platform, bin = BIN, node = process.execPath, pinned } = {}) {
  const tail = ["mcp", "--system", system];
  if (!/[\\/]node_modules[\\/]/.test(bin)) return { command: node, args: [bin, ...tail] };
  const npx = ["-y", `promptreports@${pinned ?? version()}`, ...tail];
  return platform === "win32" ? { command: "cmd", args: ["/c", "npx", ...npx] } : { command: "npx", args: npx };
}

export function entryFor(client, target, cmd) {
  if (client === "droid") return { type: "stdio", ...cmd, disabled: false };
  if (client === "copilot" && target.path[0] === "mcpServers") return { type: "local", ...cmd, tools: ["*"] };
  if (client === "cursor") return { ...cmd };
  return { type: "stdio", ...cmd };
}

const TOML_HEADER = /^\s*\[\s*mcp_servers\s*\.\s*"?promptreports"?\s*\]/m;
export const tomlBlock = (cmd) => `\n[mcp_servers.${ENTRY_NAME}]\ncommand = ${JSON.stringify(cmd.command)}\nargs = ${JSON.stringify(cmd.args)}\n`;

/** Writes the entry and returns the record `undo` uses, or null when it was already there. */
export function writeEntry(client, target, cmd) {
  if (target.format === "toml") {
    const text = existsSync(target.file) ? readFileSync(target.file, "utf8") : "";
    const block = tomlBlock(cmd);
    if (text.includes(block.trim())) return null;
    if (TOML_HEADER.test(text)) throw new Error(`${target.file} already has a promptreports server; remove that table and run setup again`);
    mkdirSync(dirname(target.file), { recursive: true });
    const added = `${text && !text.endsWith("\n") ? "\n" : ""}${block}`;
    writeFileSync(target.file, text + added);
    return { kind: "toml-block", file: target.file, block: added };
  }
  const have = currentValue(target.file, target.path);
  // The old value is kept for undo. Never copy a value that may hold the person's own key.
  if (have && (have.headers || have.env)) throw new Error(`${target.file} already has a promptreports entry with headers or env; remove it yourself and run setup again`);
  return setKey(target.file, target.path, entryFor(client, target, cmd));
}

export function undoBlock(rec) {
  if (!existsSync(rec.file)) return "gone";
  const text = readFileSync(rec.file, "utf8");
  if (!text.includes(rec.block)) return "changed by you, left alone";
  writeFileSync(rec.file, text.replace(rec.block, ""));
  return "removed";
}
