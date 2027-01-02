# Changelog

## 0.1.6

Fixed:

- After sign-in, setup stopped with `list_connectors failed with status 406`. Calls to the family server now accept both JSON and an event stream, which the server requires.

Added:

- `promptreports connect --from master-plan.html` makes a hosted plan from the data inside the file, with no repository access, and checks that the hosted snapshot id is the file's. It needs the hosted plan switched on, which it is not yet.

## 0.1.5

This release also carries everything under 0.1.4, which was staged on npm and not released.

Added:

- Every `policyascode` command. The package depends on `policyascode` 0.10.0 and runs its CLI. `setup`, `doctor` and `mcp` mean something else here, so policyascode's are under `promptreports policyascode <command>`.
- Before sign-in, setup says what is free, what needs a plan and what needs your own model key.
- In your home folder or outside a git repository, setup warns and stops unless you answer yes.
- Every config write in the plan says how far it reaches.
- Setup and the README say what your plan's request pool counts today.

Fixed:

- Setup reads the family server's list of services, so it offers the services your `.env` files name.
- Setup no longer builds an address from a service's name. It sends a key only to an address the server or the package names, and says so when there is none.

Coming, not in this release:

- Registering an agent with a typed code. Today you paste a promptcompute API key once.
- The brain step (the RepoOps adopt engine is not bundled).
- Key rotation, stage profiles and the gap check.

## 0.1.4

Fixed:

- Sign-in. Version 0.1.3 could not sign in. Setup now signs in at PromptReports ID with the `promptreports-cli` client, which the server accepts. No person has finished a sign-in with this release yet.
- `promptreports --help` exits with code 0.

Added:

- `setup --assistant <name>`: one agent, key and config entry for each assistant or system.
- `mcp --system` and `serve --system`: a local server that signs each call. The product tools need it. Tested with stand-ins, not yet against the live family.
- Keys kept in DPAPI, Keychain or Secret Service, or in a file encrypted under your passphrase.
- `undo --assistant <name>`.

Changed:

- Setup signs in to read, and asks a second time to write only for a step that writes.

Coming, not in this release:

- Every `policyascode` command from this package.
- Registering an agent with a typed code. Today you paste a promptcompute API key once.
- The brain step (the RepoOps adopt engine is not bundled).
- Offering the services your `.env` files name.
- Key rotation, stage profiles and the gap check.

## 0.1.3 and earlier

0.1.1 to 0.1.3 changed the README and pointed `promptcompute` commands to that package. 0.1.0 was the first release.
