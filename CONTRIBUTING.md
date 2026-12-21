# Contributing

Start with [the user guide](docs/usage.md) and [compatibility notes](docs/install.md). For behavior changes, keep provider-specific routing and hook checks covered by tests.

- For a bug report, include the T3EX/T3 version, OS, extension version, provider, mode, preset, expected result, and relevant installer step. Remove credentials, private paths and conversation content.
- Run `npm run prepare:github` after changing build inputs, then `npm test`. Commit the generated server entry with its sources. Edit [tools/server-entry.mjs](tools/server-entry.mjs) for activation changes.
- When adjusting a backend patch, validate the stock, patched, and upgrade fingerprints against a recognized archive before changing the pins. Keep installer backup and rollback behavior intact.
- Update the user guide and demo captions when the visible workflow changes. Use [the publishing checklist](docs/publishing.md) when cutting a release.
