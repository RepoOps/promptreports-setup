// 19.5: sign in through the browser: OAuth with PKCE and a loopback callback, as
// `promptcompute connect` does. The sign-in is a public client, so no secret is held here.
import { createServer } from "node:http";
import { pkcePair, newState, authorizeUrl, readCallback, exchangeCode, REDIRECT_PORT, AUTH_ORIGIN } from "./pc.mjs";

// A public client id (no secret). promptcompute.ai must register it with PKCE and the loopback redirect.
export const CLIENT_ID = "promptreports-cli";

function waitForRedirect(state, origin, port, ms) {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => { server.close(); fail(new Error("no sign-in within 10 minutes")); }, ms);
    const server = createServer((req, res) => {
      if (!req.url.startsWith("/callback")) { res.writeHead(404).end(); return; }
      clearTimeout(timer);
      try {
        const code = readCallback(req.url, { state, origin });
        res.writeHead(200, { "content-type": "text/plain" }).end("Signed in. You can close this tab.");
        done(code);
      } catch (e) {
        res.writeHead(400, { "content-type": "text/plain" }).end("Not signed in.");
        fail(e);
      } finally { server.close(); }
    });
    server.listen(port, "127.0.0.1");
  });
}

/** Returns { credential, orgId, orgs }. `openUrl` shows the link to the person. */
export async function signIn({ openUrl, fetch: fetchImpl = globalThis.fetch, origin = AUTH_ORIGIN, port = REDIRECT_PORT, ms = 10 * 60 * 1000 } = {}) {
  const { verifier, challenge } = pkcePair();
  const state = newState();
  const redirect = waitForRedirect(state, origin, port, ms);
  openUrl(authorizeUrl({ clientId: CLIENT_ID, state, challenge, origin }));
  const code = await redirect;
  const token = await exchangeCode({ fetch: fetchImpl, origin, clientId: CLIENT_ID, clientSecret: "", code, verifier });
  return { credential: token.access_token, orgId: token.org_id, env: token.env };
}
