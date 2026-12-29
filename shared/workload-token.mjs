#!/usr/bin/env node
// Vendored from RepoOps/promptcompute.ai scripts/workload-token.mjs at commit 6131957a6f2cc7cad2106dd5f473b08cf84da088.
// That repository is private and its Actions access is set to none, so the composite action
// actions/workload-token cannot be called from here. Do not edit this copy: refresh it from that commit.
// A job without a stored key (PromptReports wp-233 4.1). In GitHub Actions this asks GitHub for the job's
// OIDC token, makes a key for this run, exchanges the token at PromptReports ID for a one minute token bound
// to that key, and signs the DPoP proof each later call needs. docs/workload-identity-github.md says what an
// owner sets up first. No dependencies: it runs on a bare runner with Node 22.
//
//   node scripts/workload-token.mjs exchange --id-url https://accounts.promptreports.ai \
//        --github-audience <the audience the issuer was added with> --resource <product audience> \
//        [--scope "a b"] [--org-id org_...] [--key-file path]
//     Prints the access token on stdout, and masks it in the Actions log. The key is written to --key-file
//     (default $RUNNER_TEMP/promptreports-workload-key.json, owner read and write only).
//
//     With --github-output the token is masked and written to $GITHUB_OUTPUT as `token` and is not printed;
//     actions/workload-token wraps that for a workflow.
//
//   node scripts/workload-token.mjs proof --method GET --url https://... --token "$TOKEN" [--key-file path]
//     Prints the DPoP proof for one call to the product, to send as `DPoP: <proof>` beside
//     `Authorization: DPoP <token>`. Make one proof per call: a proof is used once.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { appendFileSync, chmodSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const TOKEN_EXCHANGE = "urn:ietf:params:oauth:grant-type:token-exchange";
export const SUBJECT_TOKEN_TYPE = "urn:ietf:params:oauth:token-type:access_token";

const b64u = (b) => Buffer.from(b).toString("base64url");

/** A fresh ES256 key for one run: the private JWK to keep, and the public JWK the proofs embed. */
export function makeRunKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { privateJwk: privateKey.export({ format: "jwk" }), publicJwk: publicKey.export({ format: "jwk" }) };
}

/** A DPoP proof (RFC 9449) signed by the run key. `token` adds ath, as a call to a product needs. */
export function dpopProof({ privateJwk, method, url, token, now = Date.now() }) {
  const u = new URL(url);
  const { d, ...publicJwk } = privateJwk;
  void d;
  const header = { typ: "dpop+jwt", alg: "ES256", jwk: { kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y } };
  const claims = { htm: String(method).toUpperCase(), htu: `${u.origin}${u.pathname}`, iat: Math.floor(now / 1000), jti: randomUUID(), ...(token ? { ath: b64u(createHash("sha256").update(token).digest()) } : {}) };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claims))}`;
  const sig = sign("sha256", Buffer.from(input), { key: createPrivateKey({ key: privateJwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  return `${input}.${b64u(sig)}`;
}

/** The token-exchange form the ID's outside exchange reads. */
export function exchangeForm({ githubToken, resource, scope, orgId }) {
  const f = new URLSearchParams({ grant_type: TOKEN_EXCHANGE, subject_token: githubToken, subject_token_type: SUBJECT_TOKEN_TYPE, resource });
  if (scope) f.set("scope", scope);
  if (orgId) f.set("org_id", orgId);
  return f;
}

function httpsUrl(raw, what) {
  let u;
  try { u = new URL(raw); } catch { throw new Error(`${what} is not a URL`); }
  if (u.protocol !== "https:" || u.username || u.password) throw new Error(`${what} must be an https URL with no credentials`);
  return u;
}

/** Which part failed, in plain words, for the reasons a job owner can fix. The ID's reason stays in the message. */
const HINTS = {
  unmapped_agent: "no agent is mapped to this workflow and branch: an owner adds the job_workflow_ref value on the Workload access page",
  untrusted_issuer: "GitHub is not a trusted issuer for this audience: an owner adds it on the Workload access page",
  bearer_not_allowed: "the organization refuses tokens that carry no key and GitHub job tokens carry none: an owner must turn on accept_bearer_external, which is an owner switch",
};

/** Asks the Actions runtime for this job's OIDC token for an audience. */
export async function requestGithubToken({ env = process.env, audience, fetchImpl = fetch }) {
  const base = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const bearer = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!base || !bearer) throw new Error("no GitHub OIDC token is available: give the job `permissions: id-token: write`");
  const u = httpsUrl(base, "ACTIONS_ID_TOKEN_REQUEST_URL");
  u.searchParams.set("audience", audience);
  const res = await fetchImpl(u, { headers: { Authorization: `bearer ${bearer}`, Accept: "application/json" } });
  if (!res.ok) throw new Error(`GitHub did not give a token (HTTP ${res.status})`);
  const body = await res.json();
  if (typeof body.value !== "string" || !body.value) throw new Error("GitHub's answer has no token");
  return body.value;
}

/** The whole exchange. Returns { accessToken, expiresIn, privateJwk }; a refusal throws with the ID's reason. */
export async function exchange({ idUrl, githubAudience, resource, scope, orgId, env = process.env, fetchImpl = fetch, now = Date.now(), mask = () => {} }) {
  const id = httpsUrl(idUrl, "--id-url");
  const githubToken = await requestGithubToken({ env, audience: githubAudience, fetchImpl });
  mask(githubToken);
  const key = makeRunKey();
  const endpoint = `${id.origin}/oauth/token`;
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: dpopProof({ privateJwk: key.privateJwk, method: "POST", url: endpoint, now }), Accept: "application/json" },
    body: exchangeForm({ githubToken, resource, scope, orgId }).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = String(body.reason || body.error || "no reason given").slice(0, 120);
    throw new Error(`the exchange was refused (HTTP ${res.status}): ${reason}${HINTS[reason] ? `; ${HINTS[reason]}` : ""}`);
  }
  if (typeof body.access_token !== "string") throw new Error("the ID's answer has no access_token");
  return { accessToken: body.access_token, expiresIn: body.expires_in, privateJwk: key.privateJwk };
}

export function saveKey(file, privateJwk) {
  writeFileSync(file, JSON.stringify(privateJwk), { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* not supported on this system */ }
}

export function loadKey(file) {
  const jwk = JSON.parse(readFileSync(file, "utf8"));
  createPublicKey({ key: jwk, format: "jwk" }); // throws on a file that is not a key
  return jwk;
}

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    out[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
  }
  return out;
}

export async function main(argv = process.argv.slice(2), env = process.env, fetchImpl = fetch) {
  const [cmd, ...rest] = argv;
  const a = args(rest);
  const keyFile = a["key-file"] || path.join(env.RUNNER_TEMP || tmpdir(), "promptreports-workload-key.json");
  if (cmd === "exchange") {
    for (const k of ["id-url", "github-audience", "resource"]) if (!a[k]) throw new Error(`--${k} is required`);
    const inActions = env.GITHUB_ACTIONS === "true";
    const mask = (secret) => { if (inActions) process.stdout.write(`::add-mask::${secret}\n`); };
    const r = await exchange({ idUrl: a["id-url"], githubAudience: a["github-audience"], resource: a.resource, scope: a.scope, orgId: a["org-id"], env, fetchImpl, mask });
    saveKey(keyFile, r.privateJwk);
    mask(r.accessToken);
    if (a["github-output"]) {
      if (!env.GITHUB_OUTPUT) throw new Error("--github-output needs GITHUB_OUTPUT, which only a workflow step has");
      appendFileSync(env.GITHUB_OUTPUT, `token=${r.accessToken}\nexpires-in=${r.expiresIn ?? ""}\nkey-file=${keyFile}\n`);
      return;
    }
    process.stdout.write(`${r.accessToken}\n`);
    return;
  }
  if (cmd === "proof") {
    for (const k of ["method", "url", "token"]) if (!a[k]) throw new Error(`--${k} is required`);
    process.stdout.write(`${dpopProof({ privateJwk: loadKey(keyFile), method: a.method, url: a.url, token: a.token })}\n`);
    return;
  }
  throw new Error("usage: workload-token.mjs exchange|proof (see the top of this file)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { process.stderr.write(`workload-token: ${e.message}\n`); process.exit(1); });
}
