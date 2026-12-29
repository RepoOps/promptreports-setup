// 20.11: the loop's state in one screen. It says "half on" when any part is missing and names the fix.
import { readState } from "./state.mjs";
import { loadEngine } from "./engine.mjs";
import { safeText } from "./safe.mjs";

export async function doctor({ home, repos, engine, family, out = console.log }) {
  const eng = engine ?? await loadEngine();
  const state = readState(home);
  const rows = [];
  for (const repo of repos) {
    const st = await eng.status({ repo }).catch(() => ({ hooks: false, tracked: false, lessonsWaiting: 0, lastNightly: null }));
    const job = state.jobs.some((j) => j.repo === repo);
    const key = Boolean(state.links[`key:${repo}`] ?? state.writes.some((w) => w.kind === "engine" && w.repo === repo));
    const parts = [
      ["hooks present", Boolean(st.hooks), "run `npx promptreports setup`"],
      ["repo tracked", Boolean(st.tracked), "run `npx promptreports setup` and tick this repo"],
      ["background job running", job, "run `npx promptreports setup`; setup installs the job"],
      ["model key assigned", key, "setup assigns one from your org's model key vault; the local pass runs without it"],
    ];
    rows.push({ repo, parts, lastNightly: st.lastNightly || state.lastNightly, waiting: st.lessonsWaiting || 0, available: st.available !== false });
  }
  for (const r of rows) {
    const missing = r.parts.filter(([, ok]) => !ok);
    out(`${safeText(r.repo, 160)}: ${missing.length ? "half on" : "fully on"}`);
    for (const [name, ok, fix] of r.parts) out(`  ${ok ? "yes" : "no "}  ${name}${ok ? "" : `: ${fix}`}`);
    out(`  last nightly pass: ${r.lastNightly || "never"}`);
    out(`  lessons waiting for you: ${r.waiting}`);
    if (!r.parts[3][1]) out("  without a key the local pass (no model) still runs; a key adds drafted lessons and fixes");
  }
  return rows;
}
