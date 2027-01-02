#!/usr/bin/env node
// Runs in the release workflow before anything is staged. It fails the release when the
// package breaks the rules the README states: no install script, no dependency but policyascode, and a
// license, a README and a security policy that ship with it.
import { existsSync, readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const problems = [];

for (const hook of ["preinstall", "install", "postinstall", "prepare", "prepublish", "preprepare", "postprepare"]) {
  if (pkg.scripts && Object.hasOwn(pkg.scripts, hook)) problems.push(`package.json has an install-time script: ${hook}`);
}
for (const field of ["optionalDependencies", "peerDependencies", "bundleDependencies", "bundledDependencies"]) {
  const v = pkg[field];
  if (Array.isArray(v) ? v.length : v && Object.keys(v).length) problems.push(`package.json lists ${field}`);
}
// One dependency is allowed, policyascode at one exact version. It has none of its own.
for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
  if (name !== "policyascode" || !/^\d+\.\d+\.\d+$/.test(version)) problems.push(`package.json lists a dependency other than policyascode at an exact version: ${name}@${version}`);
}
if (pkg.name !== "promptreports") problems.push(`the package name is ${pkg.name}, not promptreports`);
if (pkg.license !== "MIT") problems.push(`the license field is ${pkg.license}, not MIT`);
for (const f of ["README.md", "LICENSE", "SECURITY.md"]) {
  if (!existsSync(f)) problems.push(`${f} is missing`);
}
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(pkg.version ?? "")) problems.push(`the version is not a plain semantic version: ${pkg.version}`);

if (problems.length) {
  console.error("Release check failed:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log(`Release check passed for promptreports@${pkg.version}`);
