// 20.2: brain pages seeded only from sources it can cite. Each entry names its source
// file and line. Nothing is invented and no page text comes from outside the repo.
import { existsSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { safeText } from "./safe.mjs";

const SOURCES = ["POLICY.md", "CLAUDE.md", "AGENTS.md"];

export function seedEntries(repo) {
  const entries = [];
  const files = [...SOURCES, ...(existsSync(join(repo, "docs")) ? readdirSync(join(repo, "docs")).filter((f) => f.endsWith(".md")).slice(0, 40).map((f) => `docs/${f}`) : [])];
  for (const rel of files) {
    const p = join(repo, rel);
    if (!existsSync(p) || lstatSync(p).isSymbolicLink()) continue;
    readFileSync(p, "utf8").split(/\r?\n/).forEach((line, i) => {
      const m = /^#{1,3}\s+(.{3,100})$/.exec(line);
      if (m) entries.push({ title: safeText(m[1], 100), source: `${rel}:${i + 1}` });
    });
  }
  return entries.slice(0, 200);
}

/** One page text. Every line is a heading cited to its source; an entry with no source is dropped. */
export function renderPage(entries) {
  const body = entries.filter((e) => e.source).map((e) => `- ${e.title} (source: ${e.source})`).join("\n");
  return `# Sources this repo cites\n\nSeeded by promptreports setup from the files named on each line. A person reviews before any lesson is turned on.\n\n${body}\n`;
}
