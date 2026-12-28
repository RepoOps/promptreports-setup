# promptreports

The `promptreports` command: one setup step for the PromptReports family of products.

This repository holds the source of the npm package `promptreports`. It is public so that anyone can read exactly what the command does before they run it.

Status: the package is not released yet. The npm name is held by a placeholder (version 0.0.1) until the first release.

## What the command is for

`npx promptreports setup` is meant to be run by a person, on purpose, in their own terminal. It looks at what is on the machine, shows a plan, and only then connects the family products. It shows names of what it finds, never values.

## What it will not do

- It has no install script of any kind and no dependencies.
- It refuses to run in CI, without a terminal, and inside an agent session.
- It never prints, logs, writes or passes a secret as an argument.
- It never deletes or edits an existing `.env` file.
- `promptreports undo` removes only what `setup` wrote.

## Releases

Releases are published from CI only, with provenance, so the package on npm can be traced to a commit in this repository. Nobody publishes from a laptop.

## Reporting a problem

See SECURITY.md.
