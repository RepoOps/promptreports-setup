// The local API for systems without MCP (wp-201 44.50): POST /call {"tool": ..., "arguments": {...}}
// on 127.0.0.1 only, with a bearer token. A web page cannot use it: any Origin header is refused,
// and the Host header must name this machine and port, which stops DNS rebinding. It calls family
// tools and nothing else; it takes no URL and signs nothing the caller names.
import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const TOKEN_VAR = "PROMPTREPORTS_LOCAL_TOKEN";
export const MIN_TOKEN = 32;
const MAX_BODY = 1024 * 1024;

const same = (a, b) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export function newLocalToken() {
  return randomBytes(32).toString("base64url");
}

export async function serveLocalApi({ relay, token, port = 0 }) {
  if (typeof token !== "string" || token.length < MIN_TOKEN) throw Object.assign(new Error(`${TOKEN_VAR} must be ${MIN_TOKEN} characters or more`), { code: "REFUSED" });
  let opened = null;
  let nextId = 1;
  const rpc = async (method, params) => {
    const id = method === "notifications/initialized" ? undefined : nextId++;
    const out = (await relay.handle(JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, ...(params ? { params } : {}) }))).map((l) => JSON.parse(l));
    return out.find((m) => m.id === id) ?? out[0];
  };
  const open = async () => {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "promptreports-local-api", version: "1" } });
    if (init?.error) return init;
    await rpc("notifications/initialized");
    return null;
  };

  const server = createServer(async (req, res) => {
    const reply = (status, body) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
    const at = server.address().port;
    if (![`127.0.0.1:${at}`, `localhost:${at}`].includes(req.headers.host || "")) return reply(403, { error: "bad_host" });
    if (req.headers.origin !== undefined) return reply(403, { error: "browser_requests_refused" });
    if (!same(req.headers.authorization || "", `Bearer ${token}`)) return reply(401, { error: "bad_token" });
    if (req.method !== "POST" || req.url !== "/call") return reply(404, { error: "not_found" });
    if (!/^application\/json\b/.test(req.headers["content-type"] || "")) return reply(415, { error: "send_json" });
    try {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) return reply(413, { error: "too_large" });
        chunks.push(c);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return reply(400, { error: "not_json" }); }
      const args = body?.arguments ?? {};
      if (typeof body?.tool !== "string" || !/^[\w.-]{1,128}$/.test(body.tool) || !args || typeof args !== "object" || Array.isArray(args)) return reply(400, { error: "send tool and arguments" });
      opened ??= open();
      const failed = await opened;
      if (failed) {
        opened = null;
        return reply(502, { error: failed.error });
      }
      const answer = await rpc("tools/call", { name: body.tool, arguments: args });
      return answer?.error ? reply(502, { error: answer.error }) : reply(200, { result: answer?.result ?? null });
    } catch {
      return reply(500, { error: "failed" });
    }
  });

  await new Promise((done, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", done); });
  return server;
}
