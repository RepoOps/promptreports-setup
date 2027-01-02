# promptreports

Set up the PromptReports family on your machine, once, on purpose.

```
npx promptreports setup
```

`promptreports` is the second step of the PromptReports family setup. It looks at what is on your machine, shows you a plan of everything it will call and every file it will write, and only then connects your AI coding assistants to the family, each as its own agent with its own key, through one local server.

It shows names of what it finds. It never shows values.

## Status

The current release is 0.1.6. Version 0.1.0 was the first. Each release is built and signed by GitHub Actions; see the Provenance section on this page. Version 0.0.1 was a placeholder that held the name. This package is early, and this README says what works and what does not. [CHANGELOG.md](./CHANGELOG.md) says what changed.

What works:

- Sign-in at PromptReports ID. Setup prints a link that PromptReports ID accepts for this package. In 0.1.3 the sign-in did not complete. In 0.1.5 it completed, and setup then stopped with `list_connectors failed with status 406`.
- Name-only discovery of your AI tools, repos and MCP server names, and a plan screen that lists calls and files before anything runs.
- A local server that signs each call as an agent, with its key in your operating system key store. The product tools (memory, RepoOps, CommitOps, Sales as Code, AI Source of Truth) need it.
- One `promptreports` entry for Claude Code, Codex, Cursor, GitHub Copilot or Factory Droid. For another MCP client, setup prints the entry for you to add.
- `promptreports doctor` and `promptreports undo`.
- Every `policyascode` command, from the `policyascode` package this one depends on. It is free, works offline and needs no account. See [Commands](#commands).
- Offering the services your `.env` files name. Setup offers OAuth first. It sends a key only to an address the family server or this package names, and says so when there is none. The package names addresses for Atlassian, GitHub, HubSpot, Linear, Notion, Sentry and Stripe. Tested with stand-ins, not yet against the live family.

What has not been shown yet: a person getting past the sign-in to the end of setup with this release, and any assistant calling the live family through the local server. Both are tested with stand-ins only.

What does not work yet:

- Registering an agent with a typed code. Until it is switched on, setup asks you to paste a promptcompute API key once.
- The brain step. The RepoOps adopt engine is not in this package, so that step stops with a message after the second sign-in. It installs no hooks, lessons blocks, pages, memory setting or nightly job, and `doctor` reports "half on".
- Rotating a key. It fails closed with "Rotation is not available yet".
- Stage profiles (founder, startup, growth, enterprise) and the gap check. These are designed and not built.

## Your assistant as its own agent

Product tools (memory, RepoOps, CommitOps, Sales as Code, AI Source of Truth) act as an agent, so every call must be signed with that agent's key. A standard MCP sign-in cannot do that. A local server from this package does.

```
npx promptreports setup --assistant droid
```

Use `claude-code`, `codex`, `cursor`, `copilot`, `droid`, or a name of your own for any other MCP client. Each gets its own agent, key and approval, so you can revoke one and keep the rest. Setup shows the calls and files first, then:

1. Makes an Ed25519 key and keeps it in your operating system key store: DPAPI on Windows, Keychain on macOS, Secret Service on Linux. If none answers, the key is encrypted under a passphrase you set in `PROMPTREPORTS_KEY_PASSPHRASE`, or nothing is written.
2. Asks for a promptcompute API key (`agents:write`) that you paste once and that is not kept, and registers the agent.
3. Shows a code. In your browser you type it and approve the agent's scopes, or refuse. A refused agent stays registered with no access until you revoke it.
4. Adds one `promptreports` server to the client, for your user or for the project (you choose). The entry is a command and holds no key.
5. Makes one signed `whoami` call to check it.

When the server offers registration by typed code (it does not today), step 2 needs no API key: you check the key's fingerprint and approve the agent and its scopes on one screen, and a refusal registers nothing.

The agent asks for read scopes only, the ones the family's read tools need. Add `--allow-writes` if it should also ask for approvals and report runs (`promptreports:write` and `promptcompute:write`).

The client then starts `promptreports mcp --system <name>`. A system without MCP can run `promptreports serve --system <name>`: `POST /call` with `{"tool": "...", "arguments": {}}` on `127.0.0.1`, with a bearer token. It refuses browser requests.

The server signs only for `accounts.promptreports.ai`, `mcp.promptreports.ai` and `api.promptcompute.ai`, and takes no option that changes that. Tool results reach your assistant as data. A program that runs as your user can start the server too, so revoke the agent if you do not trust what runs there.

`promptreports undo --assistant <name>` removes that system's entry, key and record. The agent stays registered until you revoke it on its page.

| System | Tested against the live family |
| --- | --- |
| Factory Droid | Not yet through this server |
| Claude Code | Not yet |
| Codex | Not yet |
| Cursor | Not yet |
| GitHub Copilot | Not yet |
| Other MCP clients and the local API | Not yet |

## Coming next

These are not in this release, and none has a date. When one ships it moves up into "What works" at the release that carries it, and this section is rewritten at every release.

- **Registering an agent with a typed code,** with no API key to paste.
- **The brain step,** once the RepoOps adopt engine ships in this package: hooks, lessons blocks, pages that cite their source files and the nightly job.
- **One ordered flow from a new account to a first working run.** Account creation or sign-in, joining an existing organization instead of creating a second one, plan and payment, discovery, policy, the brain, keys and connections, connecting each assistant, and a proof run that shows a new assistant working in each product. Each step would have a target time; a target is a measure for us, never a promise to you.
- **Stage profiles and the gap check.** You pick founder, startup, growth or enterprise on the plan screen, and setup names what is missing for that stage (no approvals, secrets in `.env` files, no run contracts) before it turns anything on. It would show a plan first and never change a file without showing the change.
- **Reading the master plan `policyascode` writes.** If your repo has one, setup would start from it. If not, it would tell you the step that makes one.
- **Billing costs from the vendors you use.** Connect Vercel, GitHub, Railway, Claude, OpenAI, OpenRouter and others once in PromptReports, and every family product reads the same costs, each organization seeing only its own.
- **The first things to do, ranked.** Setup and `promptreports doctor` would end with the few steps to do first, ordered by how many other steps each one frees, from the same ranking the master plan and `policyascode next` use. It counts only dependencies that are written down, and says so.
- **Key rotation** after a key moves to the family vault.

## Before you run it

- Node 20 or newer.
- A terminal that you are using. Setup refuses to run without one.
- A PromptReports account. You create it, or sign in to it, in your browser during setup. Customers in the United States only for now.
- A PromptReports plan for the hosted products. Today your pool counts workflow runs and a few named extras, and activity in the other products is recorded and not charged.
- Optional, and first in the family: `npx policyascode init`. It is offline, needs no account, and writes a `POLICY.md` for your repo.

## What happens when you run it

Before it signs you in, setup says what is free, what needs a plan and what needs your own model key. In your home folder, or outside a git repository, it warns you and stops unless you answer yes. Every file in the plan says how far it reaches: this repo, or this user on this machine.

1. **Sign in.** Your browser opens at PromptReports ID, from a link setup prints. Setup uses OAuth with PKCE and a loopback callback, so no password or card ever goes through the terminal. It asks to read.
2. **Discover.** It lists the AI tools on the machine, local repos, MCP server names in your config files, and the variable names in files such as `.env` and `.env.local`. It cuts each line at the first equals sign and keeps the name.
3. **Plan.** It asks which repos to use, then lists the calls it will make and the files it will write. No step runs before you say yes.
4. **Connect assistants.** For each assistant it finds, it runs the steps in the section above. The entry it writes is a command that starts the local server, and holds no key.
5. **Brain and links.** The brain step asks you to sign in a second time to allow writes, then stops, as Status says. The links step reads one approval record and notes the link in `~/.promptreports/`.

You can stop at any step. A second run changes nothing that is already in place.

## What you can do afterward

- Use the family tools from the assistant you connected.
- Run `promptreports doctor` to see the state of the brain loop for the current repo. It says "half on" when a part is missing, which it will until the brain step ships.
- Run `promptreports undo` to remove what setup wrote.

## Commands

| Command | What it does |
| --- | --- |
| `promptreports setup` | The setup described above. It refuses to run in CI, without a terminal, and inside an agent session. |
| `promptreports setup --assistant <name>` | Connects one assistant or system as its own agent. With `--allow-writes`, it also asks for the two write scopes. |
| `promptreports mcp --system <name>` | The local signing server an MCP client starts. |
| `promptreports serve --system <name>` | The same calls as a local API on `127.0.0.1`. |
| `promptreports connect --from master-plan.html` | Makes a hosted plan from the file alone and checks it has the file's snapshot id. It shows the calls and asks first, takes an API key with `plan:read` and `plan:write`, and leaves the file as it is. The hosted service has this switched off today, so it says so and sends no plan. |
| `promptreports doctor` | Reports the state of the brain loop for the current repo. It changes nothing. |
| `promptreports undo` | Removes only what setup wrote. If you changed an entry that setup wrote, undo leaves your version. |
| `promptreports init`, `scan`, `build`, `test` and the other `policyascode` commands | Runs `policyascode` with the same arguments and exit code. `promptreports --help` lists them. |
| `promptreports policyascode <command>` | Any `policyascode` command. Use it for its `setup`, `doctor` and `mcp`, which share a name with commands above. |
| `workflows`, `login`, `logout`, `mcp` without `--system`, `install`, `uninstall`, `verify`, `model-keys` | These belong to the `promptcompute` package. `promptreports` does not run them; it prints the line that does, `npx -p promptcompute promptreports <command>`. |

## What it reads, sends and writes

**Reads.** Names only: AI tools, repos, MCP server names and variable names. Discovery skips links, runs no program, and stops at a depth, a file count and a time limit. It reads a value from a `.env` file only to hand that key to the family vault, after you say yes to that service.

**Sends.** Only the calls the plan screen listed, to PromptReports and promptcompute hosts. It signs you in, asks which services exist, registers your assistants as agents, connects the services you say yes to and reads one approval record. It never follows a redirect, never retries a key at another host, and error text carries the tool and the status, never a body.

**Writes.** The files the plan listed, the agent's key in your key store, and records in `~/.promptreports/` that never live in a repo. It never edits or deletes a `.env` file.

## Why you can trust it

- **No install script and one dependency.** The dependency is `policyascode`, pinned to one version, which has no dependencies and no install script. Installing the packages runs nothing. A test fails the build if an install script or a second dependency appears.
- **It cannot be started by text in a file.** Setup refuses in CI, with no terminal, and inside an agent session, so a hostile file or an injected instruction cannot start it.
- **No value leaves in the open.** A key found in a file is never printed, logged, written, passed as an argument or put in an error. Tests plant fake keys for ten services and check each of those places.
- **Hostile names print safely.** Terminal and direction codes are stripped from names before they print, and links are never followed.
- **Releases come from CI only,** with provenance, so the package on npm can be traced to a commit in this repository.

Check it yourself:

```
npm view promptreports scripts dependencies
npm view policyascode@0.10.0 scripts dependencies
npm pack promptreports --dry-run
npm install promptreports
npm audit signatures
```

The first two show that there is no install script and that `policyascode` is the only dependency, and `npm pack` lists exactly what is in the package. After you install it in a project, the last one verifies the signatures and provenance of what you installed.

## If something goes wrong

- **"Setup refuses to run."** You are in CI, without a terminal, or in an agent session. Open your own terminal and run it there.
- **`doctor` says "half on".** It names the missing part. The parts the brain step installs stay missing in this release.
- **You want it gone.** Run `promptreports undo`.
- **A step stopped with a message about the RepoOps adopt engine or rotation.** Those are the parts listed above as not available yet.

## Security

Please report a problem privately. See [SECURITY.md](./SECURITY.md) or use this repository's private vulnerability reporting. Do not include real secrets in a report.

## License

MIT. See [LICENSE](./LICENSE).
