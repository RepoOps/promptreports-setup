// `promptreports connect --from master-plan.html` (wp-201 39.5): the hosted plan is made from the file alone.
// The file's data block is checked against its own hash, sent to promptcompute, and the hosted snapshot id is
// read back and compared. No repository is read and the file is not changed. It runs only from a person's own
// terminal, shows every call first and asks. The API key comes from PROMPTCOMPUTE_API_KEY or is pasted once;
// it is not kept.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { assertPerson } from "./guard.mjs";
import { API_ORIGIN } from "./agentsign.mjs";
import { safeText } from "./safe.mjs";

const OPEN = '<script type="application/json" id="master-plan-data">';
const SCHEMA = "policyascode-master-plan/v1";
const MAX_FILE = 64 * 1024 * 1024;

const refuse = (message) => Object.assign(new Error(message), { code: "REFUSED" });

/** JSON with every object's keys sorted and no spaces, as the file seals it. */
export function canonicalJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
}

/** The data block of a master plan page, checked against its hash. Throws when there is none or it was edited. */
export function planRecordOf(html) {
  const i = html.indexOf(OPEN);
  const j = i < 0 ? -1 : html.indexOf("</script>", i + OPEN.length);
  let record = null;
  if (j >= 0) {
    try { record = JSON.parse(html.slice(i + OPEN.length, j)); } catch { record = null; }
  }
  if (record?.schema !== SCHEMA) throw refuse("this file has no master plan data block. Build it with `promptreports plan page`.");
  const { hash, snapshot, ...rest } = record;
  const actual = createHash("sha256").update(canonicalJson(rest)).digest("hex");
  if (hash !== actual || snapshot !== `mp-${actual.slice(0, 12)}`) throw refuse("the data block does not match its hash, so the file was edited. Build it again.");
  return record;
}

const OPTIONS = ["--from", "--plan"];

function parse(argv) {
  const out = { replace: false, plan: "main" };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--replace") out.replace = true;
    else if (OPTIONS.includes(argv[i]) && argv[i + 1] !== undefined) out[argv[i].slice(2)] = argv[++i];
    else throw refuse("use: promptreports connect --from master-plan.html [--plan name] [--replace]");
  }
  if (!out.from) throw refuse("name the file: promptreports connect --from master-plan.html");
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(out.plan)) throw refuse("a plan name is 1 to 64 characters: a to z, 0 to 9, hyphen and underscore");
  return out;
}

export async function connectFromFile({ argv, env = process.env, stdin = process.stdin, stdout = process.stdout, cwd = process.cwd(), ask, askSecret, out = (s) => stdout.write(`${s}\n`), fetch = globalThis.fetch }) {
  assertPerson({ env, stdin, stdout });
  const { from, plan, replace } = parse(argv);
  const path = resolve(cwd, from);
  let html;
  try {
    if (statSync(path).size > MAX_FILE) throw refuse("the file is larger than 64 MB");
    html = readFileSync(path, "utf8");
  } catch (e) {
    throw e.code === "REFUSED" ? e : refuse(`cannot read ${safeText(from)}`);
  }
  const record = planRecordOf(html);
  const files = Object.keys(record.files ?? {});
  const url = `${API_ORIGIN}/v1/plans/${plan}/snapshot`;

  out(`This sends the plan inside ${safeText(from)} to your PromptReports organization. Nothing has run yet.`);
  out(`  plan:  "${plan}", snapshot ${record.snapshot}, ${record.tasks?.length ?? 0} tasks`);
  out(`  sends: the file's data block: the text of ${files.length} files under openspec/ and POLICY.md, and the figures on the page`);
  out(`  call:  ${API_ORIGIN}/v1/plans (is the hosted plan on, and is there one already)`);
  out(`  call:  ${url} (save it, then read back its snapshot id)`);
  out("  write: nothing on this machine. The file keeps working offline as it is.");
  if (!/^y/i.test(await ask("\nGo on? (y/N) "))) return { done: false };

  let key = env.PROMPTCOMPUTE_API_KEY?.trim();
  if (!key) {
    out("Make a promptcompute API key with plan:read and plan:write (app.promptcompute.ai, API keys). It is not kept.");
    key = String(await askSecret("Paste the key: ")).trim();
  }
  if (!key) throw refuse("no key was given; nothing was sent");

  // Errors carry the status and the server's code, never a body or the key.
  const call = async (target, init = {}) => {
    const res = await fetch(target, { ...init, redirect: "error", headers: { authorization: `Bearer ${key}`, ...init.headers } });
    const body = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, body };
  };
  const failed = (r, what) => refuse(`${what} was refused (status ${r.status}${r.body?.error?.code ? `, ${safeText(String(r.body.error.code))}` : ""}). Nothing changed.`);

  const list = await call(`${API_ORIGIN}/v1/plans`);
  if (list.status === 404) throw refuse("hosted plans are not switched on yet. Your file works offline as it is.");
  if (!list.ok) throw failed(list, "reading your plans");
  const have = list.body?.data?.find((p) => p.plan === plan);
  if (have?.snapshot_id === record.snapshot) {
    out(`The hosted plan "${plan}" already has snapshot ${record.snapshot}.`);
    return { done: true, snapshot: record.snapshot };
  }
  if (have && !replace) throw refuse(`the hosted plan "${plan}" is at another snapshot (${safeText(String(have.snapshot_id))}). Add --replace to put this file on top of it, or --plan to make a second plan.`);

  const put = await call(url, { method: "PUT", headers: { "content-type": "application/json", ...(have ? { "if-match": `"${have.snapshot_id}"` } : {}) }, body: canonicalJson(record) });
  if (!put.ok) throw failed(put, "saving the plan");
  const back = await call(`${API_ORIGIN}/v1/plans`);
  const hosted = back.body?.data?.find((p) => p.plan === plan)?.snapshot_id;
  if (hosted !== record.snapshot) throw refuse(`the hosted plan shows snapshot ${safeText(String(hosted))}, not ${record.snapshot}. Check it before you rely on it.`);
  out(`Saved. The hosted plan "${plan}" has snapshot ${hosted}, the same as your file.`);
  return { done: true, snapshot: hosted };
}
