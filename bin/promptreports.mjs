#!/usr/bin/env node
import { main } from "../src/cli.mjs";

main().then((code) => { process.exitCode = code; }, (e) => {
  console.error(["REFUSED", "ENGINE_MISSING", "BRIDGE", "KEY_STORE", "REGISTER"].includes(e?.code) ? e.message : `promptreports stopped: ${String(e?.message || e).slice(0, 200)}`);
  process.exitCode = 1;
});
