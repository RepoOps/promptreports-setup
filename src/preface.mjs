// What setup says before it does anything (wp-201 44.41): what costs money, whether this
// folder is a doubtful place to run, and how far each config write reaches.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { safeText } from "./safe.mjs";

export const COST_LINES = Object.freeze([
  "Free, on your own machine: PolicyasCode (npx policyascode) and the RepoOps desktop app.",
  "Needs a PromptReports plan: the hosted products this setup connects to. Today your pool counts workflow runs and a few named extras, and activity in the other products is recorded and not charged.",
  "Needs your own model key or plan: every model call, such as a workflow run or the nightly brain pass, and your coding assistant.",
]);

export const THIS_USER = "this user on this machine";
export const THIS_REPO = "this repo only; shared with whoever gets the file through git";

function inGitRepo(dir) {
  for (let d = resolve(dir); ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return true;
    if (dirname(d) === d) return false;
  }
}

/** Why this folder is a doubtful place to set up from, or null. */
export function doubtfulFolder(cwd, home = homedir(), platform = process.platform) {
  const norm = (p) => (platform === "linux" ? resolve(p) : resolve(p).toLowerCase());
  if (norm(cwd) === norm(home)) return "This is your home folder: a file written here for a project applies to every session started in it or below it.";
  if (!inGitRepo(cwd)) return "This folder is not in a git repository, so a file written here is not versioned or shared with anyone.";
  return null;
}

/** Say what costs money, then warn about a doubtful folder. False means stop: the answer defaults to no. */
export async function preface({ cwd, home, ask, out, platform }) {
  for (const l of COST_LINES) out(l);
  const doubt = doubtfulFolder(cwd, home, platform);
  if (!doubt) return true;
  out(`warning: ${doubt}`);
  if (/^y/i.test(String(await ask(`Set up here anyway, in ${safeText(cwd, 200)}? (y/N) `)).trim())) return true;
  out("Nothing was done. Run setup again from inside your repository.");
  return false;
}
