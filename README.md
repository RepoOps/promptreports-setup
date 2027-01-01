# promptreports

Set up the PromptReports family on your machine, once, on purpose.

```
npx promptreports setup
```

`promptreports` is the second step of the PromptReports family setup. It looks at what is on your machine, shows you a plan of everything it will call and every file it will write, and only then connects your AI coding assistants, your repos and your services to the family, through one MCP server and one sign-in.

It shows names of what it finds. It never shows values.

## Status

The current release is 0.1.3. Version 0.1.0 was the first. Each release is built and signed by GitHub Actions; see the Provenance section on this page. Version 0.0.1 was a placeholder that held the name. This package is early, and this README says what works and what does not.

What works:

- Name-only discovery of your AI tools, repos, MCP servers and the services your `.env` files point to.
- A plan screen that lists every call and every file before anything runs. Browser sign-in is not switched on yet: in 0.1.3 it does not complete, so setup cannot connect your account today.
- One family MCP entry for each assistant it finds. Claude Code and Cursor are written for you. Codex, Copilot and Devin are listed so you can connect them by hand.
- The brain step for each repo you tick: hooks, lessons blocks and pages that cite their source files, and the setting that turns on Claude Code's memory.
- A nightly job for the brain loop, using Task Scheduler on Windows, launchd on macOS or a systemd user timer on Linux.
- `promptreports doctor` and `promptreports undo`.

What is not available yet, and says so when you reach it:

- Rotating a key after it moves to the family vault. The command fails closed with "Rotation is not available yet" and never touches the file that holds the key.
- Brain steps that depend on the RepoOps adopt engine, until that engine is published as a bundle. Without it, those steps stop with a clear message.
- Stage profiles (founder, startup, growth, enterprise) and the gap check. These are designed and not built.

## Coming next

These are plans, not features. None is built yet and none has a date. When one ships it moves up into "What works" at the release that carries it, and this section is rewritten at every release.

- **One ordered flow from a new account to a first working run.** Account creation or sign-in, joining an existing organization instead of creating a second one, plan and payment, discovery, policy, the brain, keys and connections, connecting each assistant, and a proof run that shows a new assistant working in each product. Each step would have a target time; a target is a measure for us, never a promise to you.
- **Stage profiles and the gap check.** You pick founder, startup, growth or enterprise on the plan screen, and setup names what is missing for that stage (no approvals, secrets in `.env` files, no run contracts) before it turns anything on. It would show a plan first and never change a file without showing the change.
- **Reading the master plan `policyascode` writes.** If your repo has one, setup would start from it. If not, it would tell you the step that makes one.
- **Billing costs from the vendors you use.** Connect Vercel, GitHub, Railway, Claude, OpenAI, OpenRouter and others once in PromptReports, and every family product reads the same costs, each organization seeing only its own.
- **Key rotation** after a key moves to the family vault.

## Before you run it

- Node 20 or newer.
- A terminal that you are using. Setup refuses to run without one.
- A PromptReports account. You create it, or sign in to it, in your browser during setup. Customers in the United States only for now.
- Optional, and first in the family: `npx policyascode init`. It is offline, needs no account, and writes a `POLICY.md` for your repo. Setup reads it if it is there.

## What happens when you run it

1. **Discover.** It lists the AI tools on the machine, local repos, MCP server names in your config files, and the variable names in files such as `.env` and `.env.local`. It cuts each line at the first equals sign and keeps the name.
2. **Sign in.** Your browser opens. Setup uses OAuth with PKCE and a loopback callback, so no password or card ever goes through the terminal. (This sign-in is waiting to be switched on; in 0.1.3 it does not complete.)
3. **Plan.** A plan screen lists every call setup will make and every file it will write. Nothing runs before you read it. `--yes` never moves a secret.
4. **Connect assistants.** For each assistant you tick, it adds one entry that points at the family MCP server. The entry holds a URL and no key.
5. **Set up the brain.** For each repo you tick, it installs the hooks, adds the lessons blocks to `CLAUDE.md` and `AGENTS.md`, seeds pages from sources it can cite, and installs the nightly job.
6. **Link accounts.** It links the brain to your ContextFile account and approvals to PromptCompute, as separate steps in the same plan.
7. **Offer your services.** For each service it found, it offers OAuth first. A key found in a file is only a prompt to connect that service properly. If a service has no OAuth, and you say yes, one https call hands the key to the family vault.

You can stop at any step. A second run changes nothing that is already in place.

## What you can do afterward

- Connect an assistant or an agent runtime to the family through the one MCP server, an API key, or a webhook.
- Run `promptreports doctor` any time to see the state of the brain loop on one screen: hooks present, repo tracked, background job running, key assigned, the date of the last nightly pass, and lessons waiting. It says "half on" when any part is missing and names the fix.
- Run `promptreports undo` to remove what setup wrote.

## Commands

| Command | What it does |
| --- | --- |
| `promptreports setup` | The setup described above. It refuses to run in CI, without a terminal, and inside an agent session. |
| `promptreports doctor` | Reports the state of the brain loop for the current repo. It changes nothing. |
| `promptreports undo` | Removes only what setup wrote. If you changed an entry that setup wrote, undo leaves your version. |
| `workflows`, `login`, `logout`, `mcp`, `install`, `uninstall`, `verify`, `model-keys` | These belong to the `promptcompute` package. `promptreports` does not run them; it prints the line that does, `npx -p promptcompute promptreports <command>`. |

## What it reads, sends and writes

**Reads.** Names only: AI tools, repos, MCP server names and variable names. It skips links, runs no program, and stops at a depth, a file count and a time limit. The one time it reads a value is when you say yes to moving that one key to the family vault, and the value stays in memory.

**Sends.** Only the calls the plan screen listed, to PromptReports hosts. It registers your assistants as agents, asks which services exist, links your accounts, assigns a model key for the nightly pass, and, only for a service you said yes to, makes the single vault call. It never follows a redirect, never retries a key at another host, and error text carries the tool and the status, never a body.

**Writes.** The files the plan listed, and a record in `~/.promptreports/` that never lives in a repo. It never edits or deletes a `.env` file. A lesson drafted by the nightly pass stays off until a person turns it on.

## Why you can trust it

- **No install script and no dependencies.** Installing the package runs nothing. A test fails the build if either appears.
- **It cannot be started by text in a file.** Setup refuses in CI, with no terminal, and inside an agent session, so a hostile file or an injected instruction cannot start it.
- **No value leaves in the open.** A key found in a file is never printed, logged, written, passed as an argument or put in an error. Tests plant fake keys for ten services and check each of those places.
- **Hostile names print safely.** Terminal and direction codes are stripped from names before they print, and links are never followed.
- **Releases come from CI only,** with provenance, so the package on npm can be traced to a commit in this repository.

Check it yourself:

```
npm view promptreports scripts dependencies
npm pack promptreports --dry-run
npm install promptreports
npm audit signatures
```

The first shows that there is no install script and no dependency, and the second lists exactly what is in the package. After you install it in a project, the last one verifies the signatures and provenance of what you installed.

## If something goes wrong

- **"Setup refuses to run."** You are in CI, without a terminal, or in an agent session. Open your own terminal and run it there.
- **`doctor` says "half on".** It names the missing part and the fix. Run `setup` again, since a second run adds only what is missing.
- **You want it gone.** Run `promptreports undo`.
- **A step stopped with a message about the RepoOps adopt engine or rotation.** Those are the parts listed above as not available yet.

## Security

Please report a problem privately. See [SECURITY.md](./SECURITY.md) or use this repository's private vulnerability reporting. Do not include real secrets in a report.

## License

MIT. See [LICENSE](./LICENSE).
