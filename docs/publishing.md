# Publish T3 Orchestrator

[Back to T3 Orchestrator](../README.md)

## Distribution

Publish the extension from this repository's root. T3EX fetches the root manifest and its entry files from one commit. The checked-in `server.mjs` is generated so a one-click GitHub install can load the backend module directly. Source for activation lives in [tools/server-entry.mjs](../tools/server-entry.mjs). The release ZIP uses the same generated entry.

Initial publication requires a public GitHub repository with the `t3code-extension` topic and an accessible default branch. Visibility, pushes, and release publication are separate operations. [T3EX publishing guide](https://github.com/ZiHao256/t3code-extensions/blob/main/docs/publishing.en.md)

## Build and verify

Use Node.js 22 or newer, Python 3.9 or newer, and a recognized pre-hook T3EX 0.1.17 or 0.1.18 archive. The archive stays local. Update both `plugin.json` and `package.json` to the same version before regenerating.

```text
npm run prepare:github
npm test
npm run release -- "/absolute/path/to/verified-pre-hook.backup"
```

`prepare:github` builds and refreshes the root server entry. Review and commit that generated file. The test suite verifies that the checked-in entry matches the output byte for byte. The release command also verifies the pinned archive transitions and the ZIP contents. It writes `dist/t3-orchestrator-<version>.zip`. The extension ZIP includes the project MIT license and the server entry carries the bundled T3EX MIT notice.

## Release checklist

1. Verify all tests, a clean checkout build, both manifest versions, and the generated root entry. Diff the intended publication tree for private configuration, credentials, screenshots, and local machine paths.
2. Smoke-test the GitHub installer with a public release candidate or commit and test the ZIP separately on a supported T3EX installation. Verify picker placement, shared mode/preset, fallback routing, delegation labels, installer verification, and restore availability.
3. Verify the Android command menu on a connected test device. Keep docs and demo captions explicit about what was simulated or verified on desktop.
4. Commit the source, docs, media and generated server. Add an annotated `v<version>` tag to that commit.
5. Publish the GitHub Release with the exact ZIP and its SHA-256 digest. Add the community topic after the repository is public. Once GitHub indexes it, check that T3EX Community finds the repo and its Install button loads the latest release.
6. Check README links and images on the published tag. Keep screenshots and demo source captures free of private thread content, local paths and provider account details.

Only files listed by the manifest are installed through the Community button. Docs and demo media stay in the repository. Users installed from the root URL follow the latest release, while a tag URL pins the installation.

## Automatic releases

A pull request merged into `main` starts verification on a GitHub-hosted Windows runner. Linux ARM64 and macOS Intel tests run in the private CI repository, which the owner starts by hand for a branch tip. It reports the result as the `private-ci` commit status. The publisher in the private CI repository periodically checks for a successful verification run on the merge commit. Its Oracle runner verifies the release against a stock T3EX archive, pushes the version commit and annotated tag together, and publishes the ZIP and checksum with GitHub-generated notes. A merge that sets a version above the latest tag is released under that version; otherwise the publisher uses the next patch.

The Oracle runner reads the stock archive from `/opt/t3o-release-inputs/t3ex-0.1.18-server.asar`. Keep the archive at that path readable by the runner and replace it when the supported backend fingerprint changes. In the private CI repository, **Run workflow** rehearses packaging by default.

After a merge, check the hosted verification run and the private publisher run. Then open the latest GitHub release and check that its tag matches the version in the bundled manifest. The release page should list both the ZIP and its SHA-256 checksum.

The private publisher checks for eligible merges every ten minutes. To publish an eligible merge sooner, run the private workflow with its **Publish the next eligible release** option enabled.
