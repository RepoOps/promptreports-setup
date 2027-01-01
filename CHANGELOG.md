# Changelog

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
