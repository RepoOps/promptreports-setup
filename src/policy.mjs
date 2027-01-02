// Every `policyascode` command, run through this package (wp-201 44.56). The package
// depends on `policyascode` and starts its CLI as a child process, so there is no second
// copy of its code, and its hooks, workers and exit codes behave as with `npx policyascode`.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** Commands that `promptreports <name>` hands to policyascode as they are. A test fails when
 *  the installed policyascode has a command that is neither here nor in SHARED. */
export const FORWARDED = Object.freeze([
  "init", "scan", "build", "test", "diff", "watch", "update", "migrate", "example", "sources",
  "service", "say", "learn", "coverage", "roles", "brief", "next", "plan", "work", "sandbox",
  "conformance", "validate", "connect", "hook", "preview",
]);

/** Names both CLIs use. `promptreports <name>` stays its own; policyascode's is
 *  `promptreports policyascode <name>`. */
export const SHARED = Object.freeze(["setup", "doctor", "mcp"]);

/** The installed policyascode's CLI file, read from its own package.json. */
export function policyCli() {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve("policyascode/package.json");
  return join(dirname(manifest), require(manifest).bin.policyascode);
}

/** Run policyascode with this terminal and these arguments, and answer its exit code. */
export async function runPolicy(args) {
  const child = spawn(process.execPath, [policyCli(), ...args], { stdio: "inherit" });
  // Ctrl+C reaches the child from the terminal; this process waits for it to finish.
  const stay = () => {};
  const pass = (signal) => child.kill(signal);
  process.on("SIGINT", stay);
  process.on("SIGTERM", pass);
  process.on("SIGHUP", pass);
  try {
    return await new Promise((done, failed) => {
      child.on("error", failed);
      child.on("exit", (code) => done(code ?? 1));
    });
  } finally {
    process.off("SIGINT", stay);
    process.off("SIGTERM", pass);
    process.off("SIGHUP", pass);
  }
}
