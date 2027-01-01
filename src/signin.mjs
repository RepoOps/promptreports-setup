// 19.5 and wp-201 44.52: sign in at PromptReports ID through the browser, with OAuth, PKCE and a
// loopback callback. `promptreports-cli` is a public client, so no secret is held here. The token
// is for the family MCP server only, and asks for no more than the scope named.
import { createServer } from "node:http";
import { pkcePair, newState, REDIRECT_PORT } from "./pc.mjs";
import { ISSUER, MCP_URL } from "./agentsign.mjs";

export const CLIENT_ID = "promptreports-cli";

function codeFrom(url, state) {
  const q = new URL(url, "http://127.0.0.1").searchParams;
  if (q.get("state") !== state) throw new Error("state does not match: start setup again");
  if (q.has("iss") && q.get("iss") !== ISSUER) throw new Error("the sign-in answer came from another issuer");
  if (q.get("error")) throw new Error(`PromptReports ID answered ${String(q.get("error")).replace(/[^a-z_]/gi, "").slice(0, 40)}`);
  const code = q.get("code");
  if (!code) throw new Error("no code in the redirect");
  return code;
}

function waitForRedirect(state, port, ms) {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => { server.close(); fail(new Error("no sign-in within 10 minutes")); }, ms);
    const server = createServer((req, res) => {
      if (!req.url.startsWith("/callback")) { res.writeHead(404).end(); return; }
      clearTimeout(timer);
      try {
        const code = codeFrom(req.url, state);
        res.writeHead(200, { "content-type": "text/plain" }).end("Signed in. You can close this tab.");
        done(code);
      } catch (e) {
        res.writeHead(400, { "content-type": "text/plain" }).end("Not signed in.");
        fail(e);
      } finally { server.close(); }
    });
    server.on("error", () => { clearTimeout(timer); fail(new Error(`port ${port} on this machine is in use; close what uses it and run setup again`)); });
    server.listen(port, "127.0.0.1");
  });
}

/** Returns { credential, orgId }. `openUrl` shows the link to the person. */
export async function signIn({ openUrl, fetch: fetchImpl = globalThis.fetch, scope = "promptreports:read", port = REDIRECT_PORT, ms = 10 * 60 * 1000 } = {}) {
  const { verifier, challenge } = pkcePair();
  const state = newState();
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const redirect = waitForRedirect(state, port, ms);
  openUrl(`${ISSUER}/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: CLIENT_ID, redirect_uri: redirectUri, scope, resource: MCP_URL, state, code_challenge: challenge, code_challenge_method: "S256" })}`);
  const code = await redirect;
  const res = await fetchImpl(`${ISSUER}/oauth/token`, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: CLIENT_ID, code_verifier: verifier, resource: MCP_URL }).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.access_token !== "string") throw new Error(`sign-in failed: ${String(body.error || res.status).slice(0, 60)}`);
  let orgId = null;
  try { orgId = JSON.parse(Buffer.from(body.access_token.split(".")[1], "base64url").toString("utf8")).org_id ?? null; } catch { /* the token is what matters */ }
  return { credential: body.access_token, orgId };
}
