// `promptreports setup`: the one front door (group 19). Every call it makes goes to the
// one family server with the one credential; it shows a plan listing every call and
// every file first, and nothing that moves a secret runs on --yes.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { assertPerson } from "./guard.mjs";
import { safeText } from "./safe.mjs";
import { discover } from "./discover.mjs";
import { addressFor, supportsOAuth } from "./services.mjs";
import { Family, FAMILY_MCP_URL, rows } from "./family.mjs";
import { putKeyInVault } from "./vault.mjs";
import { offerRotation } from "./rotate.mjs";
import { assistantSteps, extraDoors } from "./assistants.mjs";
import { connectSystem } from "./connect.mjs";
import { memoryStep, applyMemory } from "./memory.mjs";
import { seedEntries, renderPage } from "./seed.mjs";
import { jobFor, JOB_NAME } from "./schedule.mjs";
import { loadEngine } from "./engine.mjs";
import { readState, writeState } from "./state.mjs";
import { preface, THIS_REPO, THIS_USER } from "./preface.mjs";
import { signIn as realSignIn } from "./signin.mjs";

export const READ_SIGN_IN = "promptreports:read";
export const WRITE_SIGN_IN = "promptreports:read promptreports:write";
export const SEED_PAGE = join(".claude", "brain", "sources.md");

function run(cmd) {
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: "ignore", shell: false });
  if (r.status !== 0) throw new Error(`${cmd[0]} did not finish`);
}

/** Build the plan from what was found. Pure: it writes nothing and calls nothing. */
export function buildPlan({ found, services, home, repos, engine, platform = process.platform }) {
  const steps = [];
  const assistants = assistantSteps({ tools: found.tools, home });
  for (const a of assistants) {
    steps.push({ id: `assistant:${a.tool}`, file: a.file, group: "Assistants", secret: false, title: `Connect ${a.tool} to the one family server`,
      calls: [`register ${a.tool} as its own agent, then you approve its scopes in the browser`], writes: a.file ? [`${a.file} (the local "promptreports" server; ${a.reach}; no key)`, `${join(home, ".promptreports", "agents", `${a.system}.json`)} (ids only; ${THIS_USER})`, `your operating system key store (the agent's key; ${THIS_USER})`] : [], note: a.note, state: a.action, system: a.system });
  }
  for (const repo of repos) {
    const mem = memoryStep(repo.path);
    steps.push({ id: `brain:${repo.path}`, group: "Brain", secret: false, title: `Set up the brain for ${safeText(repo.name)}`,
      calls: [`POST ${FAMILY_MCP_URL} assign_model_key (nightly pass, spend cap)`], writes: [`${repo.path}: hooks and lessons blocks, by the RepoOps adopt engine (${THIS_REPO})`, `${join(repo.path, SEED_PAGE)} (${THIS_REPO})`, `${mem.file} (autoMemoryEnabled = true; ${THIS_REPO})`, `the nightly job on ${jobFor({ platform, home, command: ["promptreports-nightly"] }).platform} (${THIS_USER})`, `${home}/.promptreports/state.json (${THIS_USER})`], state: mem.on ? "present" : "add" });
  }
  steps.push({ id: "links", group: "Links", secret: false, title: "Link the brain to your ContextFile account and approvals to PromptCompute", calls: [`POST ${FAMILY_MCP_URL} list_approvals (check the first record)`], writes: [`${home}/.promptreports/state.json (${THIS_USER}; never a repo file)`] });
  for (const f of found.envFiles) for (const s of f.services) {
    const svc = services.find((x) => x.id === s.service);
    const url = addressFor(svc);
    if (!url) continue; // no address, so nothing to send: noAddress() tells the person
    steps.push({ id: `service:${f.file}:${s.service}`, group: "Services", secret: !supportsOAuth(svc), title: supportsOAuth(svc) ? `Connect ${svc.id} with OAuth (found in ${f.label}, ${f.repo})` : `Move the ${svc.id} key from ${f.label} (${f.repo}) to the family vault`,
      names: s.keys, calls: [supportsOAuth(svc) ? `POST ${FAMILY_MCP_URL} connect_service for ${url} (OAuth link, no key)` : `POST ${FAMILY_MCP_URL} connect_service (the key, one call, to ${url}, never written)`], writes: [], file: f.file, service: svc });
  }
  return steps;
}

/** One line per service an env file names that has no address to connect to. */
export function noAddress({ found, services }) {
  const ids = new Set(found.envFiles.flatMap((f) => f.services.map((s) => s.service)));
  return [...ids].filter((id) => !addressFor(services.find((x) => x.id === id)))
    .map((id) => `Found names for ${safeText(id, 60)}. No address is named for it, so setup sends nothing. Connect it on the Connections page.`);
}

export function renderPlan(steps, { extra = [] } = {}) {
  const out = ["This is everything setup will do. Nothing has run yet.", ""];
  for (const s of steps) {
    out.push(`[${s.group}] ${s.title}${s.state === "present" ? " (already done)" : ""}`);
    if (s.names?.length) out.push(`    names found: ${s.names.map((n) => safeText(n, 60)).join(", ")} (values are never shown)`);
    for (const c of s.calls) out.push(`    call:  ${c}`);
    for (const w of s.writes) out.push(`    write: ${safeText(w, 200)}`);
    if (s.note) out.push(`    note:  ${s.note}`);
    if (s.secret) out.push("    moves a secret: asks you each time, even with --yes");
  }
  for (const e of extra) out.push("", e);
  return out.join("\n");
}

export async function setup({ argv = [], env = process.env, stdin = process.stdin, stdout = process.stdout, home, roots, fetch, ask, out = (s) => stdout.write(`${s}\n`), openUrl, signIn = realSignIn, engine, runCommand = run, familyFactory, askSecret, connect = connectSystem, cwd = process.cwd() } = {}) {
  assertPerson({ env, stdin, stdout });
  // Before sign-in: the cost lines, and a no by default in a doubtful folder, with or without --yes.
  if (!(await preface({ cwd, home, ask, out }))) return { ran: [], skipped: [], notes: [] };
  const yes = argv.includes("--yes");
  const eng = engine ?? await loadEngine();
  const familyWith = async (scope) => {
    const { credential } = await signIn({ openUrl: openUrl || ((u) => out(`Open this link to sign in:\n\n  ${u}\n`)), fetch, scope });
    return familyFactory ? familyFactory(credential) : new Family({ credential, fetch });
  };
  // Reading what is there needs no write scope. A second sign-in asks for it only when a confirmed step writes.
  const family = await familyWith(READ_SIGN_IN);
  let writer;
  const writeFamily = async () => (writer ??= await familyWith(WRITE_SIGN_IN));
  const services = await family.services();
  const found = discover({ home, roots, services });
  const repos = found.repos.filter((r) => existsSync(join(r.path, ".git")));
  const picked = yes ? repos.slice(0, 1) : await pickRepos({ repos, ask, out });
  const steps = buildPlan({ found, services, home, repos: picked, engine: eng });
  const extra = extraDoors(found.mcp).map((m) => `Found a per-product MCP entry (${m.name}, ${m.url}). Setup adds one family entry and leaves yours; remove the extra ones when you are ready.`);
  extra.push(...noAddress({ found, services }));
  if (steps.some((s) => s.id.startsWith("brain:") || s.id.startsWith("service:"))) extra.push("The brain and service steps change your account: you sign in a second time and allow writes, only for them.");
  out(renderPlan(steps, { extra }));
  const go = yes ? true : /^y/i.test(await ask("\nRun the steps above that do not move a secret? (y/N) "));
  const state = readState(home);
  const result = { ran: [], skipped: [], notes: [] };
  if (!go) return { ...result, skipped: steps.map((s) => s.id) };
  for (const s of steps) {
    try {
      if (s.secret) {
        const a = await ask(`${s.title}? Send the value to the vault now (y/N) `);
        if (!/^y/i.test(a)) { result.skipped.push(s.id); continue; }
        const { label } = await putKeyInVault({ family: await writeFamily(), service: s.service, file: s.file, keyName: s.names[0] });
        const r = await offerRotation({ names: s.names, file: s.file, rotator: eng.rotator });
        out(`Stored ${label}.`);
        for (const l of r.lines) out(l);
        if (!r.available) out(r.message);
      } else if (s.id.startsWith("assistant:")) {
        await doAssistant({ s, argv, connect, home, env, stdin, stdout, ask, askSecret, out, fetch, state });
      } else if (s.id.startsWith("brain:")) {
        await doBrain({ s, picked, eng, family: await writeFamily(), home, state, runCommand });
      } else if (s.id === "links") {
        await doLinks({ family, state, repos: picked, out });
      } else if (s.id.startsWith("service:")) {
        const r = await (await writeFamily()).call("connect_service", { kind: "url", url: addressFor(s.service), label: s.service.id });
        // Only a sign-in link or a ready connection counts: the server also answers that a key is needed.
        if (!r.sign_in_url && r.connection?.status !== "ready") throw new Error(`${s.service.id} was not connected; add it on the Connections page`);
        out(r.sign_in_url ? `Finish ${s.service.id} in your browser: ${safeText(r.sign_in_url, 300)}` : `${s.service.id} connected.`);
      }
      result.ran.push(s.id);
    } catch (e) {
      // Error text is the code and our own message only, never a value.
      result.skipped.push(s.id);
      result.notes.push(`${s.id}: ${safeText(e.message, 200)}`);
      out(`Stopped at "${s.title}": ${safeText(e.message, 200)}`);
    }
  }
  writeState(home, state);
  return result;
}

async function pickRepos({ repos, ask, out }) {
  if (!repos.length) return [];
  repos.forEach((r, i) => out(`  ${i + 1}. ${safeText(r.name)}`));
  const a = await ask("Which repos get the brain? Numbers separated by commas, or none: ");
  const idx = String(a).split(",").map((x) => Number(x.trim()) - 1).filter((i) => repos[i]);
  return idx.map((i) => repos[i]);
}

// One agent per assistant, through the local server: the same flow as `setup --assistant`.
async function doAssistant({ s, argv, connect, home, state, ...io }) {
  if (!s.writes.length || s.state === "present") return;
  const r = await connect({ argv: ["--user", ...argv.filter((a) => a === "--allow-writes")], system: s.system, home, prefaced: true, ...io });
  if (!r.done) throw new Error("not connected yet; run promptreports setup --assistant " + s.system);
  // connect records its own writes; keep them when this run writes its state.
  state.writes.push(...readState(home).writes.filter((w) => w.system === s.system && !state.writes.some((x) => x.system === w.system && x.file === w.file)));
  state.links[`agent:${s.id.slice("assistant:".length)}`] = r.agentId;
}

async function doBrain({ s, picked, eng, family, home, state, runCommand }) {
  const repo = picked.find((r) => `brain:${r.path}` === s.id);
  if (state.jobs.some((j) => j.repo === repo.path)) return; // a second run changes nothing
  const r = await eng.apply({ repo: repo.path });
  state.writes.push({ kind: "engine", repo: repo.path, files: r.files || [] });
  await eng.add({ repo: repo.path });
  const rec = applyMemory(repo.path);
  if (rec) state.writes.push(rec);
  const page = join(repo.path, SEED_PAGE);
  if (!existsSync(page)) { mkdirSync(dirname(page), { recursive: true }); writeFileSync(page, renderPage(seedEntries(repo.path))); state.writes.push({ kind: "file", file: page }); }
  await family.call("assign_model_key", { purpose: "nightly-brain", repo: repo.name, spend_cap: "default" });
  const job = jobFor({ home, command: eng.nightlyCommand({ repo: repo.path }) });
  for (const f of job.files) { mkdirSync(dirname(f.path), { recursive: true }); writeFileSync(f.path, f.text); state.writes.push({ kind: "file", file: f.path }); }
  runCommand(job.install);
  state.jobs.push({ name: JOB_NAME, repo: repo.path, remove: job.remove });
}

async function doLinks({ family, state, repos, out }) {
  const r = await family.call("list_approvals", { limit: 1 });
  const items = rows(r);
  state.links.promptcompute = { linked: true, firstApprovalSeen: items.length > 0 };
  state.links.contextfile = { linked: true, repos: repos.map((x) => x.path) };
  out(items.length ? "The first approval record is on your approvals page." : "Linked. No approval record has arrived yet; `promptreports doctor` shows when one does.");
}
