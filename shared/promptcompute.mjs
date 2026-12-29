// [promptcompute] The PromptReports client for promptcompute Approvals. Two
// actions here need a person's sign-off: a production deploy and an AI Source of
// Truth record. Both ask promptcompute first when a key is configured; see
// docs/promptcompute.md.
//
// Node built-ins only, like the rest of scripts/, so CI needs no install step.

import { createHash, randomBytes } from "node:crypto";
import { dpopProof, exchange as exchangeWorkloadToken } from "./workload-token.mjs";

export const PRODUCT = "promptreports";
export const SCOPE = `connect:${PRODUCT}`;
/** The site is one account, so every connection uses the same external_ref. */
export const EXTERNAL_REF = PRODUCT;
export const AUTH_ORIGIN = "https://app.promptcompute.ai";
export const API_ORIGIN = "https://api.promptcompute.ai";
/** The site has no server, so it connects from a local command on a loopback port. */
export const REDIRECT_PORT = 8976;
export const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/callback`;

/** The product's action list on promptcompute. Both are existing catalog
 *  actions, so deploy decisions count with every other production deploy. */
export const ACTIONS = {
  deploy: "code.deploy.production",
  aisotRecord: "aisot.record.publish",
};

export const SERVICE = "promptreports.ai";
const SHA40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const APPROVED = new Set(["approved", "approved_with_edits", "auto_approved"]);
const REFUSED = new Set(["rejected", "denied", "expired", "cancelled"]);

export function isApproved(approval) {
  return APPROVED.has(approval?.status);
}

export function isRefused(approval) {
  return REFUSED.has(approval?.status);
}

/** The GitHub repository this site deploys from, so the approver can open the commit and pull request. */
export const REPO = "RepoOps/PromptReports";

/**
 * Args for `code.deploy.production`. `version` is the commit to deploy. `repo`
 * and `pr` let the promptcompute inbox link the commit and the pull request;
 * the PR number comes from a squash-merge subject such as "Fix the page (#220)".
 */
export function deployArgs({ commit, summary }) {
  if (typeof commit !== "string" || !SHA40.test(commit)) throw new Error("commit must be a 40 character lowercase sha");
  const change = String(summary || "").replace(/\s+/g, " ").trim().slice(0, 500);
  const pr = /\(#(\d{1,7})\)\s*$/.exec(change)?.[1];
  return { service: SERVICE, repo: REPO, ...(pr ? { pr: Number(pr) } : {}), version: commit, environment: "production", change_summary: change || `Deploy ${commit.slice(0, 7)}` };
}

const TASK_ID = /^T-[0-9A-HJKMNP-TV-Z]{26}$/;
const SESSION_ID = /^[\x21-\x7e]{1,200}$/;

/** A RepoOps task id (T- and 26 characters), or null when none is given. Throws on anything else. */
export function checkTaskId(v) {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !TASK_ID.test(v)) throw new Error("the task must be a RepoOps task id: T- and 26 characters");
  return v;
}

/** A coding session's id, or null when none is given. Throws on one the API would refuse. */
export function checkSessionId(v) {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !SESSION_ID.test(v)) throw new Error("the session id must be 1 to 200 printable characters with no spaces");
  return v;
}

/** Args for `aisot.record.publish`: ids and the digest only, never the post. */
export function aisotRecordArgs({ kind, slug, version, digest }) {
  if (typeof digest !== "string" || !HEX64.test(digest)) throw new Error("digest must be lowercase sha256 hex");
  if (!Number.isInteger(version) || version < 1) throw new Error("version must be a positive integer");
  return { record: `${kind}:${slug}@${version}`, kind, item_key: slug, digest };
}

/** True when two flat arg objects hold the same keys and values. */
export function sameArgs(a, b) {
  if (!a || !b) return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
}

// ---- Connect (OAuth authorization code with PKCE and the client secret) ----

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function pkcePair() {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export function newState() {
  return b64url(randomBytes(16));
}

export function authorizeUrl({ clientId, state, challenge, origin = AUTH_ORIGIN }) {
  const u = new URL("/oauth/authorize", origin);
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: "S256",
    external_ref: EXTERNAL_REF,
    state,
  }).toString();
  return u.href;
}

/** Checks the redirect back from promptcompute. Returns the code or throws. */
export function readCallback(url, { state, origin = AUTH_ORIGIN }) {
  const q = new URL(url, REDIRECT_URI).searchParams;
  if (q.get("state") !== state) throw new Error("state does not match: start the connect command again");
  if (q.get("error")) throw new Error(`promptcompute answered ${q.get("error")}`);
  const iss = q.get("iss");
  if (iss && new URL(iss).origin !== new URL(origin).origin) throw new Error(`unexpected issuer ${iss}`);
  const code = q.get("code");
  if (!code) throw new Error("no code in the redirect");
  return code;
}

export async function exchangeCode({ fetch: fetchImpl = globalThis.fetch, origin = AUTH_ORIGIN, clientId, clientSecret, code, verifier }) {
  const res = await fetchImpl(new URL("/oauth/token", origin).href, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI, code_verifier: verifier, client_id: clientId, client_secret: clientSecret }).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`token exchange failed: ${body.error || res.status}${body.error_description ? ` (${body.error_description})` : ""}`);
  if (typeof body.access_token !== "string" || !/^pc_(live|test)_/.test(body.access_token)) throw new Error("token response has no promptcompute key");
  return body;
}

// ---- Approvals ----

export class PromptComputeError extends Error {
  constructor(status, code, message) {
    super(`${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

export class Approvals {
  constructor({ key, origin = API_ORIGIN, fetch: fetchImpl = globalThis.fetch }) {
    if (!key) throw new Error("a promptcompute key is required");
    this.key = key;
    this.origin = origin.replace(/\/+$/, "");
    this.fetch = fetchImpl;
  }

  /**
   * PROMPTCOMPUTE_ID_EXCHANGE=1 (set by the workflow after its preflight exchange worked) picks the
   * MCP path with no stored key. Otherwise PROMPTCOMPUTE_API_KEY turns the REST client on; with
   * neither, returns null and the caller keeps its no-approver mode.
   */
  static fromEnv(env, opts = {}) {
    if (env.PROMPTCOMPUTE_ID_EXCHANGE === "1" && env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
      return new McpApprovals({ env, ...opts });
    }
    const key = env.PROMPTCOMPUTE_API_KEY;
    if (!key) return null;
    return new Approvals({ key, origin: env.PROMPTCOMPUTE_API_ORIGIN || API_ORIGIN, ...opts });
  }

  async call(method, path, body, headers = {}) {
    const res = await this.fetch(`${this.origin}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.key}`,
        accept: "application/json",
        "user-agent": "promptreports-site",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    // An edge error page (a 502 during an api deploy) is not JSON; report its status, not a parse error.
    let json;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      if (res.ok) throw new PromptComputeError(res.status, "bad_json", "the api answered with something that is not JSON");
    }
    if (!res.ok) throw new PromptComputeError(res.status, json?.error?.code || `http_${res.status}`, json?.error?.message || `HTTP ${res.status}`);
    return json;
  }

  /**
   * Creates a request, or returns the earlier one with the same idempotency key.
   * `taskId` goes as `run_id`: PromptCompute's action record reads a request whose
   * run id is a T- id as one on that RepoOps task. `sessionId` and `repo` name the
   * coding session and the repository.
   */
  request({ action, args, reason, preconditions, taskId, sessionId, repo }, { idempotencyKey } = {}) {
    const requester = { agent: "promptreports-site", ...(sessionId ? { session_id: sessionId } : {}), ...(repo ? { repo } : {}) };
    const body = { action, args, ...(reason ? { reason } : {}), ...(preconditions ? { preconditions } : {}), ...(taskId ? { run_id: taskId } : {}), requester };
    return this.call("POST", "/v1/approvals", body, idempotencyKey ? { "idempotency-key": idempotencyKey } : {});
  }

  get(id) {
    return this.call("GET", `/v1/approvals/${encodeURIComponent(id)}`);
  }

  /** Long-polls until the request is decided or timeoutMs passes. Returns the
   *  approval in whatever state it reached; the caller reads the status. */
  async wait(approval, { timeoutMs = 0, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    let a = approval;
    const deadline = now() + timeoutMs;
    let misses = 0;
    while (!isApproved(a) && !isRefused(a)) {
      const left = deadline - now();
      if (left < 1000) break;
      const seconds = Math.min(50, Math.floor(left / 1000));
      try {
        a = await this.call("GET", `/v1/approvals/${encodeURIComponent(a.id)}/wait?timeout=${seconds}`);
        misses = 0;
      } catch (err) {
        // A long-poll cut by an api deploy (502, 503, 504) or a dropped connection is not an
        // answer: poll again after a short pause. Any other error, or ten in a row, stops the wait.
        const transient = !(err instanceof PromptComputeError) || [502, 503, 504].includes(err.status);
        if (!transient || ++misses > 10) throw err;
        await sleep(Math.min(2000 * misses, 15000, Math.max(0, deadline - now())));
      }
    }
    return a;
  }

  reportExecution(id, { outcome, executedArgs, error }) {
    return this.call("POST", `/v1/approvals/${encodeURIComponent(id)}/executed`, { outcome, executed_args: executedArgs, ...(error ? { error: String(error).slice(0, 500) } : {}) });
  }
}

// ---- Approvals over MCP, with a token from the GitHub exchange (wp-233 4.3) ----
//
// The REST routes take only a pc_ key. The exchanged token (audience https://mcp.promptcompute.ai,
// DPoP bound, 60 seconds) is accepted by the MCP host, so this path calls the tools request_approval,
// get_approval and report_execution through JSON-RPC tools/call. One exchange with scope
// promptcompute:write covers all three: that scope maps to approvals:read and approvals:write on the
// host (ID_AGENT_SCOPES), and request_approval and report_execution need write, get_approval read.
//
// A token lives one minute and a long wait lasts hours, so nothing holds a token or a request open:
// every call asks tokenFor() for a live token (re-exchanging when the last one is within 15 seconds of
// its end), signs a fresh DPoP proof for that one method and URL, and the wait is a loop of short
// get_approval calls (wait_seconds 0) with a pause between, not one held request.

export const MCP_ORIGIN = "https://mcp.promptcompute.ai";
export const ID_ORIGIN = "https://accounts.promptreports.ai";
export const MCP_SCOPE = "promptcompute:write";
/** A token is re-exchanged this long before it ends. */
const TOKEN_MARGIN_MS = 15_000;
const POLL_MS = 15_000;

/** Reads the answer of a JSON-RPC POST, which the host sends as JSON or as one server-sent event. */
function readRpc(text, contentType) {
  if (!text) return undefined;
  if (/text\/event-stream/i.test(contentType || "")) {
    let last;
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try { last = JSON.parse(line.slice(5).trim()); } catch { /* not a JSON event */ }
    }
    return last;
  }
  return JSON.parse(text);
}

export class McpApprovals extends Approvals {
  constructor({ env = {}, fetch: fetchImpl = globalThis.fetch, exchange = exchangeWorkloadToken, now = Date.now, pollMs = POLL_MS } = {}) {
    super({ key: "workload-exchange", origin: API_ORIGIN, fetch: fetchImpl });
    this.key = undefined;
    this.url = new URL(env.PROMPTCOMPUTE_MCP_URL || `${MCP_ORIGIN}/mcp`).href;
    this.resource = new URL(this.url).origin;
    this.idUrl = env.PROMPTCOMPUTE_ID_URL || ID_ORIGIN;
    this.githubAudience = this.idUrl;
    this.scope = MCP_SCOPE;
    this.orgId = env.PROMPTCOMPUTE_ORG_ID || undefined;
    this.env = env;
    this.exchange = exchange;
    this.now = now;
    this.pollMs = pollMs;
    this.session = undefined;
    this.rpcId = 0;
  }

  /** A live token and the key its proofs sign with. Exchanges again when the last one is nearly over. */
  async tokenFor() {
    const s = this.session;
    if (s && this.now() < s.until) return s;
    const r = await this.exchange({ idUrl: this.idUrl, githubAudience: this.githubAudience, resource: this.resource, scope: this.scope, orgId: this.orgId, env: this.env, fetchImpl: this.fetch, now: this.now() });
    const seconds = Number.isFinite(r.expiresIn) ? r.expiresIn : 60;
    this.session = { token: r.accessToken, privateJwk: r.privateJwk, until: this.now() + Math.max(0, seconds * 1000 - TOKEN_MARGIN_MS) };
    return this.session;
  }

  /** One tools/call. Returns the tool's structured result; a tool error throws a PromptComputeError. */
  async tool(name, args) {
    const { token, privateJwk } = await this.tokenFor();
    const proof = dpopProof({ privateJwk, method: "POST", url: this.url, token, now: this.now() });
    const res = await this.fetch(this.url, {
      method: "POST",
      headers: {
        authorization: `DPoP ${token}`,
        dpop: proof,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "user-agent": "promptreports-site",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.rpcId, method: "tools/call", params: { name, arguments: args } }),
    });
    const text = await res.text();
    let rpc;
    try {
      rpc = readRpc(text, res.headers?.get?.("content-type"));
    } catch {
      if (res.ok) throw new PromptComputeError(res.status, "bad_json", "the MCP host answered with something that is not JSON");
    }
    if (!res.ok) {
      // A refused token is not worth reusing; the next call exchanges again.
      if (res.status === 401 || res.status === 403) this.session = undefined;
      throw new PromptComputeError(res.status, rpc?.error?.code ? String(rpc.error.code) : `http_${res.status}`, rpc?.error?.message || `HTTP ${res.status}`);
    }
    if (rpc?.error) throw new PromptComputeError(res.status, String(rpc.error.code ?? "rpc_error"), rpc.error.message || "the MCP host refused the call");
    const out = rpc?.result;
    if (out?.isError) throw new PromptComputeError(200, "tool_error", out.content?.map?.((c) => c.text).filter(Boolean).join(" ") || `${name} failed`);
    if (out?.structuredContent) return out.structuredContent;
    for (const c of out?.content || []) {
      try { return JSON.parse(c.text); } catch { /* the next part */ }
    }
    throw new PromptComputeError(200, "bad_result", `${name} answered with no result`);
  }

  /** Creates a request, or returns the earlier one with the same idempotency key. Never waits: wait_seconds is 0. */
  request({ action, args, reason, taskId, sessionId, repo }, { idempotencyKey } = {}) {
    if (!idempotencyKey) throw new Error("an idempotency key is required over MCP");
    const context = { requester: "promptreports-site", ...(sessionId ? { session_id: sessionId } : {}), ...(repo ? { repo } : {}) };
    return this.tool("request_approval", { action, args, reason: reason || `Run ${action}`, idempotency_key: idempotencyKey, wait_seconds: 0, ...(taskId ? { run_id: taskId } : {}), context });
  }

  get(id) {
    return this.tool("get_approval", { id, wait_seconds: 0 });
  }

  /** Polls get_approval every pollMs until the request is decided or timeoutMs passes. */
  async wait(approval, { timeoutMs = 0, now = this.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    let a = approval;
    const deadline = now() + timeoutMs;
    let misses = 0;
    while (!isApproved(a) && !isRefused(a)) {
      const left = deadline - now();
      if (left < 1000) break;
      await sleep(Math.min(this.pollMs, left));
      try {
        a = await this.get(a.id);
        misses = 0;
      } catch (err) {
        // A deploy on the host (502, 503, 504), a dropped connection or a failed exchange is not an answer: poll again.
        const transient = !(err instanceof PromptComputeError) || [502, 503, 504].includes(err.status);
        if (!transient || ++misses > 10) throw err;
        await sleep(Math.min(2000 * misses, 15000, Math.max(0, deadline - now())));
      }
    }
    return a;
  }

  reportExecution(id, { outcome, executedArgs, error }) {
    return this.tool("report_execution", { id, outcome, executed_args: executedArgs ?? {}, ...(error ? { error: String(error).slice(0, 500) } : {}) });
  }
}
