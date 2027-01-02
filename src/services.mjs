// The service list comes from the family connectors registry through the family
// API (the same data as the `list_connectors` tool), not from a copy in this package.
// The server answers { data: [{ id, title, kind, auth, tools }] }. `kind` is "family"
// for a family product and `auth` is words such as "oauth2 or bearer". An entry may
// also carry `url` and `env_prefixes`. With no env_prefixes the id itself,
// upper-cased, is the prefix (APOLLO_ for apollo).

// A key goes only to an address the server or this package names, never to one built
// from an id. The server names none today, so these are the MCP endpoints from the
// connector manifests in promptcompute.ai (packages/connectors/third-party).
export const SERVICE_ADDRESSES = Object.freeze({
  atlassian: "https://mcp.atlassian.com/v2/mcp",
  github: "https://api.githubcopilot.com/mcp/",
  hubspot: "https://mcp.hubspot.com",
  linear: "https://mcp.linear.app/mcp",
  notion: "https://mcp.notion.com/mcp",
  sentry: "https://mcp.sentry.dev/mcp",
  stripe: "https://mcp.stripe.com",
});

/** The https address for a service, or null. A bad address from the server is not replaced. */
export function addressFor(service) {
  const named = service.url ?? (Object.hasOwn(SERVICE_ADDRESSES, service.id) ? SERVICE_ADDRESSES[service.id] : null);
  if (typeof named !== "string") return null;
  try {
    const u = new URL(named);
    return u.protocol === "https:" && !u.username && !u.password ? named : null;
  } catch { return null; }
}

/** The sign-in kinds an entry names: "api_key_header or oauth2" is two. A note after a colon is dropped. */
export function authKinds(service) {
  return String(service.auth || "").split(":")[0].split(" or ").map((k) => k.trim()).filter(Boolean);
}

/** The entries an env file can name: not a family product, and one that takes a sign-in. */
export function connectable(list) {
  return list.filter((s) => s && typeof s.id === "string" && s.kind !== "family" && s.id !== "http" && authKinds(s).some((k) => k !== "none" && k !== "family"));
}

export function prefixesFor(service) {
  const given = Array.isArray(service.env_prefixes) ? service.env_prefixes : [];
  const own = String(service.id || "").toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  return [...new Set([...given, own].filter(Boolean).map((p) => (p.endsWith("_") ? p : `${p}_`)))];
}

export function supportsOAuth(service) {
  return authKinds(service).some((k) => k === "oauth" || k === "oauth2");
}

/** Map a variable name to a registry service, or null. Longest prefix wins. */
export function serviceForKey(keyName, services) {
  let best = null;
  let bestLen = 0;
  for (const s of services) {
    for (const p of prefixesFor(s)) {
      if (keyName.startsWith(p) && p.length > bestLen) {
        best = s;
        bestLen = p.length;
      }
    }
  }
  return best;
}
