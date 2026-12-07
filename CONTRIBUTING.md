# Contributing

Use Node.js 22.22.1+ and the pnpm version in package.json. With Corepack available,
run `corepack enable`; otherwise install pnpm 12.10.1 using the supported pnpm
[installation instructions](https://pnpm.io/installation). Node.js 22.22.1+ is the repository tooling baseline (including installation of pnpm through npm); published packages keep their existing Node.js >=22 runtime engines. Clone the repository, then:

```sh
pnpm install --frozen-lockfile
pnpm verify
```

Verification requires native xmllint for independent XSD conformance tests:
`sudo apt-get install libxml2-utils` on Ubuntu, `brew install libxml2` on macOS
if absent (add its bin directory to PATH), or libxml2 via your Windows development
environment. The SDK's runtime validation itself uses bundled WASM and needs no
system xmllint. Verification fails clearly when the conformance tool is absent.

`pnpm verify` checks formatting, lint, types, builds, offline tests, release-script
regressions and installed tarballs. It disables live credential tests even if
credentials are present in your shell. No real Hacienda documents are submitted.

Lint and formatting use [Biome](https://biomejs.dev) (`biome check`/`biome format`);
`pnpm format` checks formatting and `pnpm lint` runs the workspace lint.

See [the pnpm 12 verification checkpoint](docs/pnpm12-upgrade-verification.md) for the unchanged application graph, dependency-build approval and current local evidence.

## Repository guidance

Agents should start with [AGENTS.md](AGENTS.md) and the relevant package guidance.
See [architecture](docs/architecture.md) for ownership and the document lifecycle,
and [testing](docs/testing.md) for focused checks and live-test isolation.
Documentation-only changes do not require a Changeset unless they accompany a
published-package behavior change.

## Working on one package

```sh
pnpm --filter @dojocoding/hacienda-sdk build
pnpm --filter @dojocoding/hacienda-sdk test:watch
pnpm --filter @dojocoding/hacienda-sdk test clave.spec.ts
pnpm --filter @dojocoding/hacienda-sdk test:coverage
```

Run pnpm build first when starting watch mode on a fresh clone; internal imports
use built workspace artifacts. Rebuild dependencies after changing shared types.
`pnpm test` builds its dependencies automatically. `pnpm test:coverage` generates
text and lcov reports for all packages using the matching Vitest v8 provider.
Review coverage for critical auth, signing, sequence and submission paths rather
than treating a global percentage as a correctness guarantee.

Keep secrets in environment variables; .env.example lists available names, but
.env is not automatically loaded by the SDK. Never commit certificates or PINs.
Document examples must compile against public package exports; the installed
consumer suite compiles the SDK quick-start under NodeNext and bundler resolution.

Open a PR with relevant behavior tests and `pnpm changeset` for published-package
changes. Avoid unrelated lockfile changes. The four packages are linked by
Changesets, but linked groups do not force every member to release on every change.
See [the release runbook](docs/releasing.md) before versioning or publishing.

## Explicit sandbox acceptance test

`pnpm test:sandbox` requires HACIENDA_SANDBOX_E2E=1 plus HACIENDA_USERNAME,
HACIENDA_PASSWORD, HACIENDA_P12_PATH, HACIENDA_P12_PIN and
HACIENDA_SANDBOX_INVOICE (path to a valid invoice JSON with actual issuer/provider
data and a fresh unique clave). It builds, signs, submits once to the fixed
sandbox environment and asserts acceptance after polling. This creates a real
sandbox document; it never selects production. Credentials alone do not enable
this suite. Default verification remains offline.
