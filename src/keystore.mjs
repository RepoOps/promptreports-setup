// Where an agent's private key is kept (wp-201 44.49, 44.50): the operating system key store.
//   Windows  DPAPI (CurrentUser). Only the encrypted blob is written, in ~/.promptreports/keys.
//   macOS    Keychain, through `security -i`, so the key goes in on stdin and never on a command line.
//   Linux    Secret Service, through `secret-tool`, the key on stdin.
// Fallback, when no key store answers: a file encrypted with AES-256-GCM under a passphrase the
// person sets in PROMPTREPORTS_KEY_PASSPHRASE. With neither, nothing is written and we stop.
// A plain key file is never written. No error here carries the secret or the passphrase.
import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const SERVICE = "promptreports";
export const PASSPHRASE_VAR = "PROMPTREPORTS_KEY_PASSPHRASE";
export const MIN_PASSPHRASE = 12;

export class KeyStoreError extends Error {
  constructor(message) { super(message); this.code = "KEY_STORE"; }
}

const run = (cmd, args, input) => {
  const r = spawnSync(cmd, args, { input, encoding: "utf8", shell: false, windowsHide: true, timeout: 30_000 });
  return { status: r.error ? null : r.status, stdout: r.stdout || "" };
};

const checkAccount = (a) => {
  if (!/^[a-z0-9][a-z0-9-]{0,48}$/.test(a)) throw new KeyStoreError("bad key name");
  return a;
};
const blobPath = (home, account, ext) => join(home, ".promptreports", "keys", `${checkAccount(account)}.${ext}`);
const writeBlob = (path, text) => {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${text}\n`, { mode: 0o600 });
};
const removeFile = (path) => rmSync(path, { force: true });

const dpapiScript = (verb) => [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "$in = [Console]::In.ReadToEnd() -replace '[^A-Za-z0-9+/=]', ''",
  `$out = [Security.Cryptography.ProtectedData]::${verb}([Convert]::FromBase64String($in), $null, 'CurrentUser')`,
  "[Console]::Out.Write([Convert]::ToBase64String($out))",
].join("; ");

function dpapi({ home, env, exec }) {
  // The full path, so a powershell.exe planted earlier on PATH never sees a key.
  const ps = join(env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const call = (verb, input) => {
    const r = exec(ps, ["-NoProfile", "-NonInteractive", "-Command", dpapiScript(verb)], input);
    if (r.status !== 0 || !r.stdout.trim()) throw new KeyStoreError("Windows data protection did not answer");
    return r.stdout.trim();
  };
  return {
    kind: "dpapi",
    describe: "Windows data protection (DPAPI) for your user",
    set(account, secret) { writeBlob(blobPath(home, account, "dpapi"), call("Protect", Buffer.from(secret, "utf8").toString("base64"))); },
    get(account) {
      const p = blobPath(home, account, "dpapi");
      if (!existsSync(p)) return null;
      return Buffer.from(call("Unprotect", readFileSync(p, "utf8")), "base64").toString("utf8");
    },
    delete(account) { removeFile(blobPath(home, account, "dpapi")); },
  };
}

// The secret is stored base64 encoded, so it never needs quoting in the `security -i` line.
const encode = (s) => Buffer.from(s, "utf8").toString("base64");
const decode = (s) => Buffer.from(s.trim(), "base64").toString("utf8");

function keychain({ exec }) {
  const security = "/usr/bin/security";
  const get = (account) => {
    const r = exec(security, ["find-generic-password", "-s", SERVICE, "-a", checkAccount(account), "-w"]);
    return r.status === 0 && r.stdout.trim() ? decode(r.stdout) : null;
  };
  return {
    kind: "keychain",
    describe: "the macOS Keychain",
    set(account, secret) {
      exec(security, ["-i"], `add-generic-password -U -s ${SERVICE} -a ${checkAccount(account)} -w ${encode(secret)}\n`);
      // `security -i` can exit 0 after a failed command, so read it back.
      if (get(account) !== secret) throw new KeyStoreError("the macOS Keychain did not keep the key");
    },
    get,
    delete(account) { exec(security, ["delete-generic-password", "-s", SERVICE, "-a", checkAccount(account)]); },
  };
}

function secretService({ exec }) {
  const attrs = (account) => ["service", SERVICE, "account", checkAccount(account)];
  const get = (account) => {
    const r = exec("secret-tool", ["lookup", ...attrs(account)]);
    return r.status === 0 && r.stdout.trim() ? decode(r.stdout) : null;
  };
  return {
    kind: "secret-service",
    describe: "the Linux Secret Service",
    set(account, secret) {
      const r = exec("secret-tool", ["store", `--label=PromptReports ${account}`, ...attrs(account)], encode(secret));
      if (r.status !== 0 || get(account) !== secret) throw new KeyStoreError("the Secret Service did not keep the key");
    },
    get,
    delete(account) { exec("secret-tool", ["clear", ...attrs(account)]); },
  };
}

function encryptedFile({ home, env }) {
  const passphrase = () => {
    const p = env[PASSPHRASE_VAR] || "";
    if (p.length < MIN_PASSPHRASE) {
      throw new KeyStoreError(`No operating system key store answered. Set ${PASSPHRASE_VAR} (${MIN_PASSPHRASE} characters or more) in the shell that runs setup and starts your assistant, and the key is kept encrypted under it. A plain key file is never written.`);
    }
    return p;
  };
  const derive = (salt) => scryptSync(passphrase(), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return {
    kind: "encrypted-file",
    describe: `a file encrypted under ${PASSPHRASE_VAR}`,
    set(account, secret) {
      const salt = randomBytes(16);
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", derive(salt), iv);
      const data = Buffer.concat([c.update(secret, "utf8"), c.final()]);
      writeBlob(blobPath(home, account, "enc"), JSON.stringify({ v: 1, salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") }));
    },
    get(account) {
      const p = blobPath(home, account, "enc");
      if (!existsSync(p)) return null;
      const key = derive(Buffer.from(JSON.parse(readFileSync(p, "utf8")).salt, "base64"));
      try {
        const j = JSON.parse(readFileSync(p, "utf8"));
        const d = createDecipheriv("aes-256-gcm", key, Buffer.from(j.iv, "base64"), { authTagLength: 16 });
        d.setAuthTag(Buffer.from(j.tag, "base64"));
        return Buffer.concat([d.update(Buffer.from(j.data, "base64")), d.final()]).toString("utf8");
      } catch {
        throw new KeyStoreError(`the key file did not open: check ${PASSPHRASE_VAR}`);
      }
    },
    delete(account) { removeFile(blobPath(home, account, "enc")); },
  };
}

const NATIVE = { win32: dpapi, darwin: keychain, linux: secretService };

/** The store of one kind (the kind a system was set up with is in its record). */
export function keyStore(kind, { home, env = process.env, platform = process.platform, exec = run } = {}) {
  if (kind === "encrypted-file") return encryptedFile({ home, env });
  const make = NATIVE[platform];
  const store = make?.({ home, env, exec });
  if (!store || store.kind !== kind) throw new KeyStoreError(`the key was kept in ${kind}, which this machine does not have`);
  return store;
}

/** Keeps a new secret in the best store that answers, and returns that store. */
export function storeSecret(account, secret, { home, env = process.env, platform = process.platform, exec = run } = {}) {
  const make = NATIVE[platform];
  if (make) {
    const store = make({ home, env, exec });
    try {
      store.set(account, secret);
      return store;
    } catch (e) {
      if (!(e instanceof KeyStoreError)) throw new KeyStoreError("the key store did not keep the key");
    }
  }
  const file = encryptedFile({ home, env });
  file.set(account, secret);
  return file;
}
