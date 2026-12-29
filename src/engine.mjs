// The RepoOps adopt engine (briefing, session-end and pre-edit hooks, the managed
// lessons blocks in CLAUDE.md and AGENTS.md, the repo `add` step, the nightly command)
// lives in repo-dashboard (lib/adopt). It is bundled into this package at release from
// that source, into shared/repoops-adopt.mjs, not copied by hand. Until that bundle is
// built, every call fails closed with a clear message and nothing is written.
export class EngineMissing extends Error {
  constructor(what) {
    super(`${what} needs the RepoOps adopt engine, which is not bundled in this build yet. Nothing was changed.`);
    this.code = "ENGINE_MISSING";
  }
}

export const missingEngine = {
  available: false,
  async plan() { throw new EngineMissing("Brain setup"); },
  async apply() { throw new EngineMissing("Brain setup"); },
  async add() { throw new EngineMissing("Registering the repo"); },
  nightlyCommand() { throw new EngineMissing("The nightly pass"); },
  async status() { return { hooks: false, tracked: false, lessonsWaiting: 0, lastNightly: null, available: false }; },
};

/** Contract: plan({repo}) -> { files: string[] }, apply({repo}) -> { files: string[] } and idempotent,
 *  add({repo}), nightlyCommand({repo}) -> [exe, ...args], status({repo}) -> { hooks, tracked, lessonsWaiting, lastNightly }.
 *  Lessons the engine drafts stay inactive (20.7): this package never turns one on. */
export async function loadEngine(importer = () => import("../shared/repoops-adopt.mjs")) {
  try { const m = await importer(); return { available: true, ...m.default ?? m }; } catch { return missingEngine; }
}
