# Releasing promptreports

Releases are published from CI only. Nobody publishes from a laptop, and there is no stored npm token.

## How a release goes out

1. The package source is synced into this repository from the PromptReports repository by a pull request here. A person reviews that pull request, which shows exactly what will ship.
2. When the pull request merges and `package.json` changes on `main`, the workflow `.github/workflows/release-promptreports.yml` runs in the `npm-release` environment.
3. The workflow runs `scripts/check-release.mjs`. It fails the release if the package has an install script, any dependency other than `policyascode` at an exact version, the wrong name or license, or is missing its README, LICENSE or SECURITY.md.
4. The workflow runs `npm stage publish`. This stages the version on npm. It is **not public** yet.
5. A maintainer approves the staged version with two-factor sign-in. Until then nobody can install it.

## Approving a staged release

On npmjs.com, open the package and use the Staged Packages tab, then Approve. Or in a terminal:

```
npm stage list promptreports
npm stage view <stage-id>
npm stage approve <stage-id>
```

npm asks for your one-time code. To refuse a release, use `npm stage reject <stage-id>`.

npm fixes a version's README when it is published, so a wrong README can only be corrected by a new version. Read the Status section of the README before you approve. It must say which version is current and must not call a released version a placeholder or pre-release.

Before approving, look at what is staged: `npm stage download <stage-id>` fetches the tarball, and the README, `package.json` and file list should match the pull request you reviewed.

## Trust settings (set once on npmjs.com)

- Trusted publisher: GitHub Actions, organization `RepoOps`, repository `promptreports-setup`, workflow `release-promptreports.yml`. The workflow runs in the `npm-release` environment. The environment name is left blank on npmjs.com, so npm does not check it; to bind it, delete the trusted publisher and create it again with that name.
- Allowed actions: stage publish only. Do not allow direct publish or dist-tag changes from CI.
- Publishing access: require two-factor authentication and disallow bypass tokens.

## Requirements

Staging needs npm 11.15.0 or newer, and trusted publishing needs Node 22.14 or newer. The workflow installs a pinned npm for this reason.
