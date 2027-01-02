# Contributing to Stella Selfie

Use a Node.js version allowed by [package.json](package.json) and npm. Clone [Stella-Selfie](https://github.com/tower1229/Stella-Selfie) and run these checks from the repository root.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run verify:bundle
npm audit --audit-level=high
```

The build replaces `dist/`. Keep personal files elsewhere. Unit tests use temporary workspaces and generated fixtures. They do not require an OpenClaw account, a provider key or a real avatar. The bundle check inspects the npm dry run offline. The audit contacts npm.

## What to change

- Describe the user-visible behavior and provide a regression test. Cover both chat and plugin paths when changing shared validation.
- Check prompt integrity and ownership in [camera requests](scripts/camera-request.ts) against [the timeline guide](references/timeline-integration.md). Assert the prompt sent to the mock provider, including details that should stay out of the frame.
- Keep both READMEs, [plugin integration](references/plugin-integration.md), and the [joint setup](docs/tri-suite/README.md) aligned. Update [the changelog](CHANGELOG.md) for user-visible changes.
- Keep runtime dependencies empty. Check the package file list against `package.json`, including the native entry, scene protocol, camera modules, manifest and city catalog.
- Use synthetic fixtures. Keep private workspaces, generated media, credentials and local output out of commits.

## Optional host checks

With an installed OpenClaw package, run `node scripts/verify-plugin-runtime.mjs <absolute-openclaw-package-directory>` after building. It injects a local provider into the host runtime. This probe uses the public media decoder for JPEG, PNG and WebP and checks rejection of damaged pixel data before and after mock generation. It does not use paid generation. Test discovery in both load orders and delivery to the current chat separately using the [joint setup](docs/tri-suite/README.md). Local installation, real generation and publication require separate authorization.

Include the checks you actually ran in your pull request. Follow the [code of conduct](CODE_OF_CONDUCT.md) and use the [private security channel](SECURITY.md) for sensitive reports.
