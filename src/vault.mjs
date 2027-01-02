// A key found in a file goes to the family vault in one https call (19.7, 19.14).
// The value is read into memory here, sent, and dropped. It is never printed, logged,
// written, passed as an argument, put in an error, or retried to another host.
// The agent that asks for a connection never sees the value: this runs in a person's
// own terminal and returns only { ok, label }.
import { lstatSync, openSync, readSync, closeSync, fstatSync } from "node:fs";
import { addressFor } from "./services.mjs";

function readValue(file, keyName) {
  if (lstatSync(file).isSymbolicLink()) throw new Error("that file is a link; skipped");
  const fd = openSync(file, "r");
  try {
    const st = fstatSync(fd);
    const buf = Buffer.alloc(Math.min(st.size, 256 * 1024));
    readSync(fd, buf, 0, buf.length, 0);
    for (const line of buf.toString("utf8").split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (m && m[1] === keyName) return m[2].trim().replace(/^(['"])(.*)\1$/, "$2");
    }
  } finally { closeSync(fd); }
  return null;
}

/**
 * service: a registry entry. The call is the hub's connect_service for a key based
 * service, made through the one family server, then read back by label.
 */
export async function putKeyInVault({ family, service, file, keyName, label }) {
  const lbl = label || `${service.id} (promptreports setup)`;
  const url = addressFor(service);
  if (!url) throw new Error(`no address is named for ${service.id}; the key was not sent`);
  let value = readValue(file, keyName);
  if (!value || value.length < 4) throw new Error("the file holds no usable value for that name");
  try {
    await family.call("connect_service", { kind: "mcp_key", url, header_name: service.header_name || "Authorization", key: value, label: lbl });
  } finally {
    value = null;
  }
  if (!(await family.hasConnection(lbl))) throw new Error(`the vault did not confirm ${lbl}`);
  return { ok: true, label: lbl };
}
