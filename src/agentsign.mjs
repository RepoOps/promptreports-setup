// The family's agent signatures, as PromptReports ID and PromptCompute already check them
// (the same shapes as `promptcompute`'s packages/cli/src/signin.ts and mcp-bridge.ts and the
// SDK's agentSigner). Nothing here is a new scheme:
//   RFC 7523  client assertion, Ed25519, for the ID's token and device endpoints
//   RFC 9449  DPoP proof on every call that carries an ID agent token
//   RFC 9421  HTTP message signature, for registering the agent's version
// Every function takes the URL it signs for and refuses any that is not a family URL.
import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";

export const ISSUER = "https://accounts.promptreports.ai";
export const API_ORIGIN = "https://api.promptcompute.ai";
export const MCP_URL = "https://mcp.promptreports.ai/mcp";
/** The family host's audience: a token for it names the agent that acts. */
export const RESOURCE = "https://promptreports.ai";
export const ASSERTION_LIFE_S = 120;
const FAMILY_ORIGINS = new Set([ISSUER, API_ORIGIN, new URL(MCP_URL).origin]);

/** The signer signs for the three family hosts and nothing else. */
export function familyUrl(url) {
  let u;
  try { u = new URL(url); } catch { u = null; }
  if (!u || u.username || u.password || !FAMILY_ORIGINS.has(u.origin)) throw Object.assign(new Error("refusing to sign for a host outside the family"), { code: "BAD_HOST" });
  return u;
}

const b64url = (v) => Buffer.from(v).toString("base64url");

/** A new Ed25519 pair. `secret` is what the key store keeps. */
export function newAgentKey() {
  const jwk = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  return { secret: JSON.stringify({ d: jwk.d, x: jwk.x }), publicJwk: { kty: "OKP", crv: "Ed25519", x: jwk.x } };
}

/** The signing key from a stored secret. A KeyObject, so printing it shows no key bytes. */
export function loadAgentKey(secret) {
  try {
    const { d, x } = JSON.parse(secret);
    return { key: createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d, x }, format: "jwk" }), publicJwk: { kty: "OKP", crv: "Ed25519", x } };
  } catch {
    throw new Error("the stored agent key is not readable; run setup again for this system");
  }
}

const signed = (header, payload, key) => {
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${input}.${b64url(sign(null, Buffer.from(input), key))}`;
};

/** RFC 7638 SHA-256 thumbprint of the public key: the fingerprint the approval screen shows. */
export function fingerprint({ x }) {
  return createHash("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x })).digest("base64url");
}

/** A single use statement of at most two minutes, signed by a key that is not registered yet (wp-201 44.51). */
export function registrationStatement({ key, publicJwk }, typ, aud, claims, now = new Date()) {
  familyUrl(aud);
  const iat = Math.floor(now.getTime() / 1000);
  return signed({ alg: "EdDSA", typ, jwk: publicJwk }, { ...claims, aud, iat, exp: iat + ASSERTION_LIFE_S, jti: randomUUID() }, key);
}

/** A single use assertion that this agent, at this version, is calling `aud`. */
export function assertion({ agentId, keyId, versionId, key }, aud, now = new Date()) {
  familyUrl(aud);
  const iat = Math.floor(now.getTime() / 1000);
  return signed({ alg: "EdDSA", typ: "JWT", kid: keyId }, { iss: agentId, sub: agentId, aud, iat, exp: iat + ASSERTION_LIFE_S, jti: randomUUID(), agent_version_id: versionId }, key);
}

/** A DPoP proof for one call, bound to the access token. */
export function dpopProof({ key, publicJwk }, method, url, accessToken, now = new Date()) {
  const u = familyUrl(url);
  return signed(
    { typ: "dpop+jwt", alg: "EdDSA", jwk: publicJwk },
    { htm: method, htu: `${u.origin}${u.pathname}`, iat: Math.floor(now.getTime() / 1000), jti: randomUUID(), ath: createHash("sha256").update(accessToken, "ascii").digest("base64url") },
    key,
  );
}

/** RFC 9421 headers over @method, @target-uri and content-digest, as the registry asks. */
export function messageSignature({ keyId, key }, method, url, body, now = new Date(), nonce = randomBytes(18).toString("base64url")) {
  familyUrl(url);
  const digest = `sha-256=:${createHash("sha256").update(body).digest("base64")}:`;
  const params = `("@method" "@target-uri" "content-digest");created=${Math.floor(now.getTime() / 1000)};nonce="${nonce}";keyid="${keyId}";alg="ed25519";tag="promptcompute-agent"`;
  const base = `"@method": ${method}\n"@target-uri": ${url}\n"content-digest": ${digest}\n"@signature-params": ${params}`;
  return { "content-digest": digest, "signature-input": `sig=${params}`, signature: `sig=:${sign(null, Buffer.from(base), key).toString("base64")}:` };
}

/** The proof of holding a key that the registry asks for when it is added. */
export function signChallenge(key, message) {
  return sign(null, Buffer.from(message), key).toString("base64url");
}
