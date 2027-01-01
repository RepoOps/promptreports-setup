// `setup` runs only from a person's own terminal (19.3). It refuses in CI, with no
// terminal, and inside an agent session, so injected text cannot start it.
const CI_VARS = ["CI", "GITHUB_ACTIONS", "GITLAB_CI", "BUILDKITE", "CIRCLECI", "TF_BUILD", "JENKINS_URL", "TEAMCITY_VERSION", "RAILWAY_ENVIRONMENT", "VERCEL"];
const AGENT_VARS = ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID", "CURSOR_AGENT", "CURSOR_TRACE_ID", "GEMINI_CLI", "DEVIN_SESSION_ID", "COPILOT_AGENT", "OPENCODE", "AIDER_SESSION", "FACTORY_SESSION_ID", "FACTORY_PROJECT_DIR", "FACTORY_SESSION_ORIGIN", "DROID_PROJECT_DIR", "DROID_PARENT_SESSION_ID"];

/** Returns a reason string when setup must refuse, or null when a person is at the keyboard. */
export function refusal({ env = process.env, stdin = process.stdin, stdout = process.stdout } = {}) {
  for (const k of CI_VARS) if (env[k] && env[k] !== "0" && env[k] !== "false") return `it is running in CI (${k} is set)`;
  const agent = AGENT_VARS.find((k) => env[k]) || Object.keys(env).find((k) => /^CODEX_/.test(k) && env[k]);
  if (agent) return `it is running inside an agent session (${agent} is set)`;
  if (!stdin.isTTY || !stdout.isTTY) return "there is no terminal a person is using";
  return null;
}

export function assertPerson(opts) {
  const why = refusal(opts);
  if (why) {
    const e = new Error(`promptreports setup refused: ${why}. Run it yourself, in your own terminal.`);
    e.code = "REFUSED";
    throw e;
  }
}
