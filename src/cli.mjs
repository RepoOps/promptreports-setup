import { createInterface } from "node:readline/promises";
import { createInterface as createLines } from "node:readline";
import { Writable } from "node:stream";
import { homedir } from "node:os";
import { assertPerson } from "./guard.mjs";
import { setup } from "./setup.mjs";
import { doctor } from "./doctor.mjs";
import { undo } from "./undo.mjs";
import { connectSystem } from "./connect.mjs";
import { connectFromFile } from "./plan.mjs";
import { createRelay, loadSystemAgent, serveStdio } from "./bridge.mjs";
import { newLocalToken, serveLocalApi, TOKEN_VAR } from "./localapi.mjs";
import { checkSystem } from "./systems.mjs";
import { FORWARDED, runPolicy } from "./policy.mjs";

const USAGE = `promptreports setup [--assistant droid|claude-code|codex|cursor|copilot|<name>] [--user|--project] [--allow-writes]
promptreports mcp --system <name>              the local server your MCP client starts
promptreports serve --system <name> [--port N] the same calls as a local API, for systems without MCP
promptreports doctor | undo [--assistant <name>]
promptreports connect --from master-plan.html  make the hosted plan from the file (switched off today)
promptreports <policyascode command>           ${FORWARDED.join(", ")}
promptreports policyascode <command>           any policyascode command, with its setup, doctor and mcp
Run \`npx promptreports setup\` yourself, in your own terminal.`;

const flag = (args, name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1] ?? "";
};

/** Only these options: the local servers take no URL, host or issuer from anywhere. */
function only(args, names) {
  for (let i = 0; i < args.length; i += 2) {
    if (!names.includes(args[i]) || args[i + 1] === undefined) throw Object.assign(new Error(`unknown option. ${USAGE}`), { code: "REFUSED" });
  }
}

/** A terminal that asks, and can ask without showing what is typed. */
function terminal() {
  let muted = false;
  const output = new Writable({ write(chunk, _e, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const rl = createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
  return {
    ask: (q) => rl.question(q),
    async askSecret(q) {
      process.stdout.write(q);
      muted = true;
      try { return await rl.question(""); } finally { muted = false; process.stdout.write("\n"); }
    },
    close: () => rl.close(),
  };
}

export async function main(argv = process.argv.slice(2)) {
  const [cmd, ...rest] = argv;
  if (cmd === "policyascode") return runPolicy(rest);
  // `connect --from <file>` is this package's; every other `connect` is policyascode's.
  if (cmd === "connect" && rest.includes("--from")) {
    const term = terminal();
    try { return (await connectFromFile({ argv: rest, ask: term.ask, askSecret: term.askSecret })).done ? 0 : 1; }
    finally { term.close(); }
  }
  if (FORWARDED.includes(cmd)) return runPolicy(argv);
  const home = homedir();
  if (cmd === "setup") {
    assertPerson();
    const term = terminal();
    try {
      const system = flag(rest, "--assistant");
      if (system !== undefined) return (await connectSystem({ argv: rest, system, home, ask: term.ask, askSecret: term.askSecret })).done ? 0 : 1;
      const roots = [process.cwd(), `${home}/Projects`, `${home}/code`, `${home}/src`];
      const r = await setup({ argv: rest, home, roots, ask: term.ask, askSecret: term.askSecret });
      return r.notes.length ? 1 : 0;
    } finally { term.close(); }
  }
  if (cmd === "mcp" && rest.includes("--system")) {
    only(rest, ["--system"]);
    const system = checkSystem(flag(rest, "--system"));
    const note = (s) => process.stderr.write(`promptreports mcp: ${s}\n`);
    const agent = loadSystemAgent({ home, system });
    note(`signing as ${agent.agentId} for ${system}`);
    await serveStdio({ relay: createRelay({ agent, note }), lines: createLines({ input: process.stdin, crlfDelay: Infinity }), send: (l) => process.stdout.write(`${l}\n`) });
    return 0;
  }
  if (cmd === "serve") {
    only(rest, ["--system", "--port"]);
    const system = checkSystem(flag(rest, "--system"));
    const agent = loadSystemAgent({ home, system });
    const given = process.env[TOKEN_VAR];
    const token = given || newLocalToken();
    const server = await serveLocalApi({ relay: createRelay({ agent }), token, port: Number(flag(rest, "--port") ?? 0) || 0 });
    console.error(`promptreports serve: http://127.0.0.1:${server.address().port}/call as ${agent.agentId}`);
    if (!given) console.error(`Token for this run (or set ${TOKEN_VAR}): ${token}`);
    await new Promise((done) => process.once("SIGINT", done));
    server.close();
    return 0;
  }
  if (cmd === "doctor") { await doctor({ home, repos: [process.cwd()] }); return 0; }
  if (cmd === "undo") { undo({ home, system: flag(rest, "--assistant") }); return 0; }
  console.log(USAGE);
  if (["--help", "-h", "help"].includes(cmd)) return 0;
  if (cmd && ["workflows", "login", "logout", "mcp", "install", "uninstall", "verify", "model-keys"].includes(cmd)) {
    console.log(`"${cmd}" is a command of the promptcompute package: npx -p promptcompute promptreports ${argv.join(" ")}`);
  }
  return cmd ? 2 : 0;
}
