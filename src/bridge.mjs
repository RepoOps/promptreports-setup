// The local server (wp-201 44.49, 44.50): relays JSON-RPC to the one family MCP server as the
// agent of one outside system. The same signing as `promptcompute`'s mcp-bridge: trade the
// product grant for a 60 second ID agent token, then send each call with a fresh DPoP proof.
// Fixed hosts only: no option or environment value changes where it signs or sends. What the
// family answers is passed through as data; nothing in it is run or read as an instruction.
import { ISSUER, MCP_URL, RESOURCE, assertion, dpopProof, loadAgentKey } from "./agentsign.mjs";
import { keyStore } from "./keystore.mjs";
import { keyAccount, readRecord } from "./systems.mjs";
import { safeText } from "./safe.mjs";

const TOKEN_EXCHANGE = "urn:ietf:params:oauth:grant-type:token-exchange";
const PRODUCT_GRANT_TYPE = "urn:promptreports:params:oauth:token-type:product-grant";
const JWT_TYPE = "urn:ietf:params:oauth:token-type:jwt";
const REFRESH_MARGIN_S = 10;
const CALL_TIMEOUT_MS = 300_000;

export class BridgeError extends Error {
  constructor(message) { super(message); this.code = "BRIDGE"; }
}

/** The agent of a system, with its key read from the key store into memory. */
export function loadSystemAgent({ home, system, env, platform, exec }) {
  const record = readRecord(home, system);
  if (!record?.agent_id || !record.version_id || !record.grants?.length) throw new BridgeError(`${system} is not set up. Run promptreports setup --assistant ${system} in your own terminal.`);
  const secret = keyStore(record.key_store, { home, env, platform, exec }).get(keyAccount(system));
  if (!secret) throw new BridgeError(`the key of ${system} is not in the key store. Run promptreports undo --assistant ${system}, then set it up again.`);
  return { system, agentId: record.agent_id, keyId: record.key_id, versionId: record.version_id, grants: record.grants, ...loadAgentKey(secret) };
}

export function sseMessages(body) {
  return body.split(/\r?\n\r?\n/).map((e) => e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n")).filter((d) => d.trim());
}

const rpcError = (id, message, code = -32000) => JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Returns `handle(line)`, which resolves to the lines to send back to the client. */
export function createRelay({ agent, fetch: fetchImpl = globalThis.fetch, now = () => new Date(), note = () => {} }) {
  let token = null;
  let pending = null;
  let sessionId = null;
  let protocolVersion = null;
  let initLine = null;

  const exchange = async () => {
    const live = agent.grants.filter((g) => g.product === "promptreports" && Date.parse(g.expires_at) > now().getTime()).sort((a, b) => b.scopes.length - a.scopes.length)[0];
    if (!live) throw new BridgeError(`the approval for ${agent.system} has ended. Run promptreports setup --assistant ${agent.system} again.`);
    const tokenUrl = `${ISSUER}/oauth/token`;
    const res = await fetchImpl(tokenUrl, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: TOKEN_EXCHANGE, subject_token: live.grant_id, subject_token_type: PRODUCT_GRANT_TYPE, actor_token: assertion(agent, tokenUrl, now()), actor_token_type: JWT_TYPE, resource: RESOURCE, scope: live.scopes.join(" ") }),
      signal: AbortSignal.timeout(15_000),
    });
    let t = {};
    try { t = await res.json(); } catch { /* the status says enough */ }
    if (!res.ok || typeof t.access_token !== "string") {
      throw new BridgeError(`PromptReports ID refused this agent (${safeText(t.reason || t.error || res.status, 60)}). A revoked agent, key or grant stays refused.`);
    }
    const life = Math.min(Math.max(Number(t.expires_in) || 60, 1), 3600);
    token = { value: t.access_token, until: now().getTime() + (life - REFRESH_MARGIN_S) * 1000 };
    return token.value;
  };
  const currentToken = () => {
    if (token && now().getTime() < token.until) return Promise.resolve(token.value);
    pending ??= exchange().finally(() => { pending = null; });
    return pending;
  };

  const call = async (method, body, fresh = false, timeoutMs = CALL_TIMEOUT_MS) => {
    const send = (value) => fetchImpl(MCP_URL, {
      method,
      redirect: "error",
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        accept: "application/json, text/event-stream",
        authorization: `DPoP ${value}`,
        dpop: dpopProof(agent, method, MCP_URL, value, now()),
        ...(sessionId && !fresh ? { "mcp-session-id": sessionId } : {}),
        ...(protocolVersion && !fresh ? { "mcp-protocol-version": protocolVersion } : {}),
      },
      ...(body === undefined ? {} : { body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const first = await currentToken();
    const res = await send(first);
    if (res.status !== 401) return res;
    if (token?.value === first) token = null;
    return send(await currentToken());
  };

  const read = async (res, isInit) => {
    const sid = res.headers.get("mcp-session-id");
    if (sid) sessionId = sid;
    const text = await res.text();
    const raw = (res.headers.get("content-type") || "").includes("text/event-stream") ? sseMessages(text) : text.trim() ? [text.trim()] : [];
    const messages = [];
    for (const r of raw) {
      try {
        const v = JSON.parse(r);
        if (v?.jsonrpc !== "2.0" || Array.isArray(v)) continue;
        if (isInit && typeof v.result?.protocolVersion === "string") protocolVersion = v.result.protocolVersion;
        messages.push(v);
      } catch { /* not JSON-RPC: dropped */ }
    }
    return messages;
  };

  const reopen = async () => {
    if (!initLine) return false;
    const res = await call("POST", initLine, true);
    if (!res.ok) return false;
    const before = sessionId;
    await read(res, true);
    if (!sessionId || sessionId === before) return false;
    await (await call("POST", JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }))).text();
    note("the family server session had ended; opened a new one");
    return true;
  };

  const handle = async (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return [rpcError(null, "Parse error", -32700)];
    }
    if (!msg || typeof msg !== "object") return [rpcError(null, "Parse error", -32700)];
    if (Array.isArray(msg)) return [rpcError(null, "Batches are not supported; send one message at a time", -32600)];
    const isRequest = msg.id !== undefined && typeof msg.method === "string";
    const isInit = msg.method === "initialize";
    const fail = (why) => (isRequest ? [rpcError(msg.id, why)] : (note(why), []));
    try {
      if (isInit) {
        initLine = line;
        sessionId = null;
        protocolVersion = null;
      }
      const sentWith = sessionId;
      let res = await call("POST", line, isInit);
      if (res.status === 404 && sentWith && !isInit) {
        if (!(await reopen())) return fail("the family server session ended and a new one could not be opened");
        res = await call("POST", line);
      }
      if (res.status === 202 || res.status === 204) return [];
      if (!res.ok) {
        // The status and the server's error code only: a body is never echoed.
        let code = "";
        try { const b = await res.json(); code = b?.error?.data?.code || b?.error?.code || (typeof b?.error === "string" ? b.error : ""); } catch { /* no code */ }
        return fail(`the family server answered ${res.status}${code ? ` (${safeText(code, 60)})` : ""}`);
      }
      const messages = await read(res, isInit);
      const out = messages.map((m) => JSON.stringify(m));
      if (isRequest && !messages.some((m) => m.id === msg.id || (m.id === null && m.error))) out.push(rpcError(msg.id, "the family server sent no answer"));
      return out;
    } catch (e) {
      return fail(e instanceof BridgeError ? e.message : "could not reach the family server");
    }
  };

  const close = async () => {
    if (!sessionId) return;
    try { await (await call("DELETE", undefined, false, 5_000)).text(); } catch { /* idle sessions close by themselves */ }
    sessionId = null;
  };

  return { handle, close };
}

/** MCP over stdio: one message per line in, answers on stdout, notes on stderr. */
export async function serveStdio({ relay, lines, send }) {
  let ready = Promise.resolve();
  const inFlight = new Set();
  const deliver = async (line) => {
    for (const out of await relay.handle(line)) send(out);
  };
  for await (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // initialize goes first and alone, so later calls carry its session.
    if (/"method"\s*:\s*"initialize"/.test(line)) {
      await Promise.all(inFlight);
      ready = deliver(line);
      await ready;
      continue;
    }
    await ready;
    const p = deliver(line).finally(() => inFlight.delete(p));
    inFlight.add(p);
  }
  await Promise.all(inFlight);
  await relay.close();
}
