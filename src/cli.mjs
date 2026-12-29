import { createInterface } from "node:readline/promises";
import { homedir } from "node:os";
import { assertPerson } from "./guard.mjs";
import { setup } from "./setup.mjs";
import { doctor } from "./doctor.mjs";
import { undo } from "./undo.mjs";

export async function main(argv = process.argv.slice(2)) {
  const [cmd, ...rest] = argv;
  const home = homedir();
  if (cmd === "setup") {
    assertPerson();
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const roots = [process.cwd(), `${home}/Projects`, `${home}/code`, `${home}/src`];
      const r = await setup({ argv: rest, home, roots, ask: (q) => rl.question(q) });
      return r.notes.length ? 1 : 0;
    } finally { rl.close(); }
  }
  if (cmd === "doctor") { await doctor({ home, repos: [process.cwd()] }); return 0; }
  if (cmd === "undo") { undo({ home }); return 0; }
  console.log("promptreports setup | doctor | undo\nRun `npx promptreports setup` yourself, in your own terminal.");
  if (cmd && ["workflows", "login", "logout", "mcp", "install", "uninstall", "verify", "model-keys"].includes(cmd)) {
    console.log(`"${cmd}" is a command of the promptcompute package: npx -p promptcompute promptreports ${argv.join(" ")}`);
  }
  return cmd ? 2 : 0;
}
