// The service list comes from the family connectors registry through the family
// API (the same data as the `list_connectors` tool), not from a copy in this package.
// Entry shape: { id, name, auth: "oauth"|"api_key"|..., env_prefixes?: string[] }.
// With no env_prefixes the id itself, upper-cased, is the prefix (APOLLO_ for apollo).

export function prefixesFor(service) {
  const given = Array.isArray(service.env_prefixes) ? service.env_prefixes : [];
  const own = String(service.id || "").toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  return [...new Set([...given, own].filter(Boolean).map((p) => (p.endsWith("_") ? p : `${p}_`)))];
}

export function supportsOAuth(service) {
  return service.auth === "oauth" || service.oauth === true;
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
