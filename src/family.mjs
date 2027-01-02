// The one door. Every family call goes to the one family MCP server (or the family
// API it fronts) with one credential. This package never calls a per-product endpoint.
import { connectable } from "./services.mjs";

export const FAMILY_MCP_URL = "https://mcp.promptreports.ai/mcp";
export const FAMILY_HOST = "mcp.promptreports.ai";
// OAuth sign-in and the registry reads use the family API, the same operations as
// the hub tools list_connectors and list_connections (promptcompute.ai /v1).
export const FAMILY_API_ORIGIN = "https://api.promptcompute.ai";

export class FamilyError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function checkOrigin(url, allowed) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !allowed.includes(u.host)) throw new FamilyError("bad_host", `refusing to call ${u.host}: only the family host is allowed`);
}

/** Calls hub tools through the one family MCP server (JSON-RPC tools/call). */
export class Family {
  constructor({ credential, fetch: fetchImpl = globalThis.fetch, url = FAMILY_MCP_URL } = {}) {
    if (!credential) throw new FamilyError("no_credential", "sign in first");
    checkOrigin(url, [FAMILY_HOST, new URL(FAMILY_API_ORIGIN).host]);
    this.url = url;
    this._fetch = fetchImpl;
    this._credential = credential;
  }

  async call(tool, args = {}) {
    const res = await this._fetch(this.url, {
      method: "POST",
      redirect: "error", // never followed to another host
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${this._credential}` }, // the server answers 406 without both
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
    }).catch(() => { throw new FamilyError("network", `the family server did not answer ${tool}`); });
    // Error text names the tool and the status only: never the request body, never the response body.
    if (!res.ok) throw new FamilyError("http", `${tool} failed with status ${res.status}`);
    const body = await res.json().catch(() => ({}));
    if (body.error || body.result?.isError) throw new FamilyError("tool", `${tool} was refused by the family server`);
    const c = body.result?.structuredContent ?? tryJson(body.result?.content?.[0]?.text);
    return c ?? {};
  }

  /** The services an env file can name, from the family connectors registry (list_connectors). */
  async services() {
    return connectable(rows(await this.call("list_connectors", {})));
  }

  async hasConnection(label) {
    return rows(await this.call("list_connections", {})).some((c) => c.label === label);
  }

  /** Register an assistant as an agent with its own identity (19.11). Returns the agent id only. */
  async registerAgent({ name, kind }) {
    const r = await this.call("register_agent", { name, kind });
    return r.agent_id || r.id || null;
  }
}
/** The rows of a list answer: the family server puts them in `data`. */
export function rows(answer) {
  return Array.isArray(answer?.data) ? answer.data : [];
}
function tryJson(t) { try { return JSON.parse(t); } catch { return null; } }
