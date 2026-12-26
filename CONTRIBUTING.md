# Contributing to Stella Selfie

Use a Node.js version allowed by [package.json](package.json) and npm. Clone [Stella-Selfie](https://github.com/tower1229/Stella-Selfie) and run these checks from the repository root.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run verify:bundle
npm audit --audit-level=high
```

The build replaces `dist/`. Keep personal files elsewhere. Unit tests and the bundle check use temporary workspaces and generated fixtures. They do not require an OpenClaw account, a provider key or a real avatar. The audit contacts npm.

## What to change

- Describe the user-visible behavior and provide a regression test. Cover both chat and plugin paths when changing shared validation.
- Keep prompt decisions in [SKILL.md](SKILL.md) and [the timeline guide](references/timeline-integration.md). Test the exact prompt passed through the CLI. For a new scene rule, include an example of what should stay in the frame and what should be omitted.
- Keep the two READMEs, the plugin contract, and CLI help aligned. Update [the changelog](CHANGELOG.md) for user-visible changes.
- Keep runtime dependencies empty. If the compiled runtime needs a new module, update both `RUNTIME_FILES` in `scripts/skill-bundle.mjs` and `.clawhubignore`.
- Use synthetic fixtures. Keep private workspaces, generated media, credentials and local output out of commits.

## Optional host checks

With an installed OpenClaw package, run `node scripts/verify-plugin-runtime.mjs <absolute-openclaw-package-directory>` after building. It injects a local provider into the host runtime. For a configured Agent, `npm run smoke -- --agent <id>` prepares and releases three sets of reference snapshots. Neither command requests a paid image. Real generation, local installation and publication are separate actions.

To inspect the files for a release, run `npm run release:clawhub -- --prepare-only`. Check the release notes printed by the command and the version, manifest and fingerprint under `out/clawhub-candidates/`. The script uses the introductory text under the matching version heading in `CHANGELOG.md`, before the first `###` subsection. `--changelog` overrides it. Without either, review the fallback from Git history carefully. Keep the candidate only as long as needed for verification or release. Never publish from a test run.

Include the checks you actually ran in your pull request. Follow the [code of conduct](CODE_OF_CONDUCT.md) and use the [private security channel](SECURITY.md) for sensitive reports.
