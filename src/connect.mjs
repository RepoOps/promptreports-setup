// `promptreports setup --assistant <name>`: one outside system, one agent, one key in the key
// store, one entry in that client's config (wp-201 44.36, 44.49, 44.50). It runs only from a
// person's own terminal, shows every call and write first, and carries on where it stopped.
import { hostname } from "node:os";
import { assertPerson } from "./guard.mjs";
import { newAgentKey, loadAgentKey, API_ORIGIN, ISSUER, MCP_URL } from "./agentsign.mjs";
import { keyStore, storeSecret } from "./keystore.mjs";
import { registerAgent, registerByCode, approveGrants, DEFAULT_SCOPES, WRITE_SCOPES, RegisterError } from "./register.mjs";
import { CLIENTS, targets, serverCommand, writeEntry, tomlBlock, entryFor } from "./clients.mjs";
import { checkSystem, keyAccount, readRecord, writeRecord } from "./systems.mjs";
import { createRelay, loadSystemAgent } from "./bridge.mjs";
import { readState, writeState } from "./state.mjs";
import { preface, THIS_USER } from "./preface.mjs";

export const API_KEY_VAR = "PROMPTCOMPUTE_API_KEY";
const NAMES = { "claude-code": "Claude Code", codex: "Codex", cursor: "Cursor", copilot: "GitHub Copilot", droid: "Factory Droid" };

/** One whoami through the new entry's own path: the key store, the ID and the family server. */
export async function checkConnection({ home, system, env, platform, exec, fetch, now }) {
  const relay = createRelay({ agent: loadSystemAgent({ home, system, env, platform, exec }), fetch, now });
  const ask = async (id, method, params) => JSON.parse((await relay.handle(JSON.stringify({ jsonrpc: "2.0", id, method, params })))[0] ?? "{}");
  const init = await ask(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "promptreports-setup", version: "1" } });
  if (init.error) return { ok: false, why: init.error.message };
  await relay.handle(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  const me = await ask(2, "tools/call", { name: "whoami", arguments: {} });
  await relay.close();
  return me.error || me.result?.isError ? { ok: false, why: me.error?.message || "whoami was refused" } : { ok: true };
}

async function chooseTarget({ client, list, argv, ask, out }) {
  if (argv.includes("--project") && list.some((t) => t.scope === "project")) return list.find((t) => t.scope === "project");
  if (argv.includes("--user") || list.length === 1) return list[0];
  list.forEach((t, i) => out(`  ${i + 1}. ${t.file} (${t.reach})`));
  const a = Number(String(await ask(`Where should ${NAMES[client]} read the server from? 1 or 2: `)).trim());
  if (!list[a - 1]) throw Object.assign(new Error("no file chosen; nothing was changed"), { code: "REFUSED" });
  return list[a - 1];
}

export async function connectSystem({ argv = [], system, env = process.env, stdin = process.stdin, stdout = process.stdout, home, cwd = process.cwd(), ask, askSecret, out = (s) => stdout.write(`${s}\n`), fetch, platform = process.platform, exec, sleep, now, check = checkConnection, host = hostname(), prefaced = false }) {
  assertPerson({ env, stdin, stdout });
  checkSystem(system);
  if (!prefaced && !(await preface({ cwd, home, ask, out }))) return { done: false };
  const list = targets(system, { home, cwd });
  const target = list.length ? await chooseTarget({ client: system, list, argv, ask, out }) : null;
  const cmd = serverCommand(system, { platform });
  const record = readRecord(home, system) ?? { system };
  const name = `${NAMES[system] ?? system} on ${host}`.slice(0, 200);
  // An approval that has ended is asked for again; the agent and its key stay.
  const at = now ? now().getTime() : Date.now();
  // No write scope unless the person asks for it on the command line.
  const scopes = argv.includes("--allow-writes") ? [...DEFAULT_SCOPES, ...WRITE_SCOPES] : DEFAULT_SCOPES;
  const live = (record.grants ?? []).filter((g) => Date.parse(g.expires_at) > at);
  const writes = scopes.filter((s) => WRITE_SCOPES.includes(s));
  const approved = live.some((g) => g.product === "promptreports") && writes.every((s) => live.some((g) => g.scopes.includes(s)));
  const apiKeyGiven = Boolean(env[API_KEY_VAR]?.trim());

  out(`This connects ${NAMES[system] ?? system} to the PromptReports family as its own agent. Nothing has run yet.`);
  out("");
  out(record.key_store ? "  key:   already kept, used again" : "  key:   a new Ed25519 key, kept in your operating system key store, never in a file in plain form");
  out(`         (the key store is for ${THIS_USER})`);
  if (!record.version_id && !apiKeyGiven) {
    out(`  call:  ${ISSUER} (register the agent "${name}" and its public key: you type a code in your browser and approve these scopes: ${scopes.join(" ")})`);
    out(`  or:    ${API_ORIGIN}/v1/agents with a key you paste once, if the server does not offer the code yet, then you approve the scopes`);
  } else {
    if (!record.version_id) out(`  call:  ${API_ORIGIN}/v1/agents (register the agent "${name}", its public key and a version), with the key in ${API_KEY_VAR}`);
    if (!approved) out(`  call:  ${ISSUER} (you approve these scopes in your browser: ${scopes.join(" ")})`);
  }
  out(`  call:  ${MCP_URL} (one whoami to check it works)`);
  out(`  write: ${home}/.promptreports/agents/${system}.json (ids only; ${THIS_USER})`);
  if (target) out(`  write: ${target.file}, the "promptreports" server (${target.reach}); an earlier entry of that name is replaced and undo puts it back`);
  else out(`  write: no client file. You add the entry printed at the end to ${system} yourself.`);
  if (target) out(`  write: ${home}/.promptreports/state.json (what setup wrote, for undo; ${THIS_USER})`);
  if (!/^y/i.test(await ask("\nGo on? (y/N) "))) return { done: false };

  const save = () => writeRecord(home, system, record);
  let agentKey;
  if (!record.key_store) {
    // The key is kept before anything is registered, so a registered agent always has its key.
    const made = newAgentKey();
    record.key_store = storeSecret(keyAccount(system), made.secret, { home, env, platform, exec }).kind;
    save();
    agentKey = loadAgentKey(made.secret);
  } else {
    const secret = keyStore(record.key_store, { home, env, platform, exec }).get(keyAccount(system));
    if (!secret) throw new RegisterError(`the key of ${system} is gone from the key store. Run promptreports undo --assistant ${system}, then set it up again.`);
    agentKey = loadAgentKey(secret);
  }

  let approvedNow = approved;
  if (!record.version_id && !apiKeyGiven && !record.agent_id && (await registerByCode({ record, save, name, key: agentKey.key, publicJwk: agentKey.publicJwk, scopes, out, fetch, sleep, now }))) {
    // One approval covered the agent and its scopes, unless the environment holds the version for review.
    approvedNow = record.grants.length > 0;
  }
  if (!record.version_id) {
    let apiKey = env[API_KEY_VAR]?.trim();
    if (!apiKey) {
      out("");
      out("Make a promptcompute API key with agents:write for your production environment (app.promptcompute.ai, API keys).");
      out("It is used for these calls and not kept. Revoke it when setup ends.");
      apiKey = String(await askSecret("Paste the key: ")).trim();
    }
    if (!apiKey) throw new RegisterError("no key was given; run setup again when you have one");
    await registerAgent({ record, save, name, key: agentKey.key, publicJwk: agentKey.publicJwk, apiKey, fetch, now });
    apiKey = null;
  }
  if (record.version_status === "pending_review") {
    out(`This environment holds new agent versions for review. Accept version ${record.version_id} on the agent's page, then run this again.`);
    delete record.version_status;
    save();
    return { done: false };
  }
  if (!approvedNow) {
    const { orgId, grants } = await approveGrants({ agent: { agentId: record.agent_id, keyId: record.key_id, versionId: record.version_id, key: agentKey.key }, scopes, out, fetch, sleep, now });
    record.org_id = orgId;
    record.grants = grants;
    save();
  }

  if (target) {
    const state = readState(home);
    const rec = writeEntry(system, target, cmd);
    if (rec) state.writes.push({ ...rec, system });
    writeState(home, state);
    out(`Wrote the promptreports server to ${target.file} (${target.reach}).`);
  } else {
    out("Add this server to your client:");
    out(JSON.stringify({ mcpServers: { promptreports: entryFor(system, { path: [] }, cmd) } }, null, 2));
    out(`For Codex style TOML:${tomlBlock(cmd)}`);
    out(`Without MCP, run: promptreports serve --system ${system}`);
  }

  const checked = await check({ home, system, env, platform, exec, fetch, now });
  out(checked.ok ? `Checked: ${record.agent_id} signed a whoami and the family answered.` : `Not checked: ${checked.why}`);
  out(`Revoke this agent at any time on its page in promptcompute (${record.agent_id}).`);
  if (record.key_store === "encrypted-file") out("The key is encrypted under PROMPTREPORTS_KEY_PASSPHRASE: set it in the shell that starts your assistant.");
  return { done: true, checked: checked.ok, agentId: record.agent_id };
}

export { CLIENTS };
