// Registering a system's agent:
//   PromptReports ID registration  the program signs a request, the person types a code and approves the agent and its
//                                  product scopes on one screen; no API key (wp-201 44.51)
//   promptcompute /v1/agents       the way for a server without that: register, key challenge, add key, register version
//                                  (needs a key with agents:write, pasted once by the person, used here and dropped),
//   PromptReports ID device flow   then the person approves the agent's product scopes
// Errors name the step and the server's error code, never a key, a token or a whole body.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { API_ORIGIN, ISSUER, RESOURCE, assertion, fingerprint, messageSignature, registrationStatement, signChallenge } from "./agentsign.mjs";
import { safeText } from "./safe.mjs";

export const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
export const JWT_BEARER = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

/**
 * The scopes the family read tools need, and no write scope (wp-201 44.53). The file is a copy of
 * promptcompute.ai's packages/catalog/src/data/family-read-scopes.json, which a test there keeps
 * true to the family server's tools.
 */
export const DEFAULT_SCOPES = JSON.parse(readFileSync(new URL("./read-scopes.json", import.meta.url), "utf8")).read_set;
/** Added only with --allow-writes: asking for an approval and reporting a run. */
export const WRITE_SCOPES = ["promptreports:write", "promptcompute:write"];

export class RegisterError extends Error {
  constructor(message) { super(message); this.code = "REGISTER"; }
}

const json = async (res) => {
  try {
    const v = await res.json();
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
};
const why = (body, status) => safeText(body?.error?.code || (typeof body?.error === "string" ? body.error : "") || `status ${status}`, 80);

/** Registers the agent, its key and a first version. `save` runs after each step, so a second run carries on. */
export async function registerAgent({ record, save, name, key, publicJwk, apiKey, fetch: fetchImpl = globalThis.fetch, now = () => new Date() }) {
  const call = async (step, method, path, body, headers = {}) => {
    const url = `${API_ORIGIN}${path}`;
    const res = await fetchImpl(url, {
      method,
      redirect: "error",
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => { throw new RegisterError(`${step}: api.promptcompute.ai did not answer`); });
    const out = await json(res);
    if (!res.ok) throw new RegisterError(`${step} was refused (${why(out, res.status)})`);
    return out;
  };

  if (!record.agent_id) {
    const a = await call("registering the agent", "POST", "/v1/agents", JSON.stringify({ name }));
    if (!/^agt_[0-9a-z]+$/.test(a.id || "")) throw new RegisterError("registering the agent: no agent id came back");
    record.agent_id = a.id;
    save();
  }
  const id = record.agent_id;
  if (!record.key_id) {
    const ch = await call("asking for the key challenge", "GET", `/v1/agents/${id}/key-challenge`);
    // Sign only the challenge of this agent, never text the server chose freely.
    if (typeof ch.nonce !== "string" || !/^[\w.~+/=-]{16,128}$/.test(ch.nonce)) throw new RegisterError("asking for the key challenge: no challenge came back");
    const k = await call("adding the key", "POST", `/v1/agents/${id}/keys`, JSON.stringify({ public_jwk: publicJwk, nonce: ch.nonce, signature: signChallenge(key, `promptcompute-agent-key:${id}:${ch.nonce}`) }));
    if (!/^agk_[0-9a-z]+$/.test(k.id || "")) throw new RegisterError("adding the key: no key id came back");
    record.key_id = k.id;
    save();
  }
  if (!record.version_id) {
    const empty = createHash("sha256").update("").digest("hex");
    const manifest = {
      code: { kind: "sha256", value: createHash("sha256").update(`promptreports local signing server for ${record.system}`).digest("hex") },
      model: { provider: record.system, id: "chosen-in-the-client" },
      prompt_sha256: empty,
      tool_config_sha256: createHash("sha256").update("[]").digest("hex"),
    };
    const body = JSON.stringify({ manifest });
    const path = `/v1/agents/${id}/versions`;
    const v = await call("registering the version", "POST", path, body, messageSignature({ keyId: record.key_id, key }, "POST", `${API_ORIGIN}${path}`, body, now()));
    if (!/^(pcv|agv)_[0-9a-z]+$/.test(v.id || "")) throw new RegisterError("registering the version: no version id came back");
    record.version_id = v.id;
    record.version_status = v.status || "active";
    save();
  }
}

const formPost = (fetchImpl) => (url, fields) => fetchImpl(url, {
  method: "POST",
  redirect: "error",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(Object.entries(fields).filter(([, v]) => v !== undefined)),
  signal: AbortSignal.timeout(20_000),
});

/** Waits for the person as RFC 8628 says and returns the approved answer. `request` sends one poll. */
async function waitForPerson({ start, request, refused, sleep, now }) {
  let interval = Math.min(Math.max(Number(start.interval) || 5, 1), 60);
  const until = now().getTime() + (Number(start.expires_in) || 600) * 1000;
  while (now().getTime() < until) {
    await sleep(interval * 1000);
    let res;
    try {
      res = await request();
    } catch {
      continue;
    }
    if (res.status >= 500) continue;
    const t = await json(res);
    if (res.ok) return t;
    if (t.error === "authorization_pending") continue;
    if (t.error === "slow_down") { interval = Math.min(interval + 5, 60); continue; }
    if (t.error === "access_denied") throw new RegisterError("you denied the request");
    throw new RegisterError(`${refused} (${why(t, res.status)})`);
  }
  throw new RegisterError("the code expired before anyone approved it; run setup again");
}

const grantsOf = (list) => (Array.isArray(list) ? list : []).map((g) => ({ product: String(g.product), grant_id: String(g.grant_id), scopes: (g.scopes || []).map(String), expires_at: String(g.expires_at) }));
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Registers the agent with a typed code and no API key. Returns false when the server does not offer it
 * (404), and then nothing was sent but a signed request. The private key never leaves this machine.
 */
export async function registerByCode({ record, save, name, key, publicJwk, scopes = DEFAULT_SCOPES, days, out, fetch: fetchImpl = globalThis.fetch, sleep = realSleep, now = () => new Date() }) {
  const startUrl = `${ISSUER}/oauth/agent_registration`;
  const resultUrl = `${startUrl}/result`;
  const post = formPost(fetchImpl);
  const statement = (typ, aud, claims) => registrationStatement({ key, publicJwk }, typ, aud, claims, now());
  const start = await post(startUrl, { request: statement("agent-registration+jwt", startUrl, { name, system: record.system, scope: scopes.join(" "), grant_days: days }) })
    .catch(() => { throw new RegisterError("accounts.promptreports.ai did not answer"); });
  if (start.status === 404) return false;
  const s = await json(start);
  if (!start.ok || typeof s.device_code !== "string" || typeof s.user_code !== "string") throw new RegisterError(`the ID refused to register the agent (${why(s, start.status)})`);
  // The address is the ID's own, whatever the answer says.
  out(`Open ${ISSUER}/device`);
  out(`and enter the code ${safeText(s.user_code, 20)}`);
  out(`The screen must show this key fingerprint: ${fingerprint(publicJwk)}`);
  out("It also lists the agent's name and every scope it asks for. Refuse if anything differs. Waiting for you...");

  const dh = createHash("sha256").update(s.device_code).digest("base64url");
  const t = await waitForPerson({ start: s, sleep, now, refused: "the ID refused to register the agent", request: () => post(resultUrl, { device_code: s.device_code, proof: statement("agent-registration-proof+jwt", resultUrl, { dh }) }) });
  if (!/^agt_[0-9a-z]+$/.test(t.agent_id || "") || !/^agk_[0-9a-z]+$/.test(t.key_id || "") || !/^(pcv|agv)_[0-9a-z]+$/.test(t.version_id || "")) throw new RegisterError("registering the agent: the ids did not come back");
  Object.assign(record, { agent_id: t.agent_id, key_id: t.key_id, version_id: t.version_id, version_status: t.version_status || "active", org_id: typeof t.org_id === "string" ? t.org_id : null, grants: grantsOf(t.product_grants) });
  save();
  return true;
}

/** The device flow: the person approves on PromptReports ID; returns the org and the product grant ids. */
export async function approveGrants({ agent, scopes = DEFAULT_SCOPES, days, out, fetch: fetchImpl = globalThis.fetch, sleep = realSleep, now = () => new Date() }) {
  const deviceUrl = `${ISSUER}/oauth/device_authorization`;
  const tokenUrl = `${ISSUER}/oauth/token`;
  const post = formPost(fetchImpl);
  const auth = (url) => ({ client_id: agent.agentId, client_assertion_type: JWT_BEARER, client_assertion: assertion(agent, url, now()) });

  const start = await post(deviceUrl, { ...auth(deviceUrl), scope: scopes.join(" "), grant_days: days }).catch(() => { throw new RegisterError("accounts.promptreports.ai did not answer"); });
  const s = await json(start);
  if (!start.ok || typeof s.device_code !== "string" || typeof s.user_code !== "string") throw new RegisterError(`the ID refused the request to act for you (${why(s, start.status)})`);
  // The address is the ID's own, whatever the answer says.
  out(`Open ${ISSUER}/device`);
  out(`and enter the code ${safeText(s.user_code, 20)}`);
  out("The screen lists every product and scope this agent asks for. Waiting for you to approve or deny...");

  const t = await waitForPerson({ start: s, sleep, now, refused: "the ID refused the request to act for you", request: () => post(tokenUrl, { ...auth(tokenUrl), grant_type: DEVICE_GRANT, device_code: s.device_code, resource: RESOURCE }) });
  if (typeof t.access_token !== "string") throw new RegisterError("the ID refused the request to act for you (no token came back)");
  let orgId = null;
  try { orgId = JSON.parse(Buffer.from(t.access_token.split(".")[1], "base64url").toString("utf8")).org_id ?? null; } catch { /* the grants are what matter */ }
  return { orgId, grants: grantsOf(t.product_grants) };
}
