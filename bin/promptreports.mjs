#!/usr/bin/env node
import { main } from "../src/cli.mjs";

main().then((code) => { process.exitCode = code; }, (e) => {
  console.error(e?.code === "REFUSED" || e?.code === "ENGINE_MISSING" ? e.message : `promptreports stopped: ${String(e?.message || e).slice(0, 200)}`);
  process.exitCode = 1;
});
