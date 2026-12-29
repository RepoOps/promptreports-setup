// 20.4: turn on autoMemoryEnabled in .claude/settings.json (a top level key).
import { join } from "node:path";
import { setKey, currentValue } from "./jsonfile.mjs";

export const settingsFile = (repo) => join(repo, ".claude", "settings.json");
export const memoryStep = (repo) => ({ file: settingsFile(repo), path: ["autoMemoryEnabled"], value: true, on: currentValue(settingsFile(repo), ["autoMemoryEnabled"]) === true });
export const applyMemory = (repo) => setKey(settingsFile(repo), ["autoMemoryEnabled"], true);
