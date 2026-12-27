# Agent Guide

This repository has two codebases in one pnpm workspace:

- `gpx/`: a TypeScript ESM library for GPX parsing and manipulation.
- `website/`: a SvelteKit static site that consumes `gpx` and ships to Azure Static Web Apps.

The base of this project, especially the `gpx` package, comes from the open source `gpx.studio` project (https://github.com/gpxstudio/gpx.studio). Prefer preserving established behavior and patterns unless the task clearly requires divergence. If we can maintain ability to introduce updates from `gpx.studio` we want to do so. Especially the `gpx` package should not be edited unless absolutely necessary.

## Tech Stack

- Package management: pnpm workspace
- Language and modules: TypeScript with ESM
- GPX library: custom `gpx` package built with `tsc`
- Frontend: Svelte 5 and SvelteKit with the static adapter
- Styling and UI: Tailwind CSS, bits-ui, lucide-svelte
- Client-side state and storage: Immer and Dexie
- Mapping and visualization: MapLibre GL, Chart.js, MapTiler tiles
- Content and docs: mdsvex and Crowdin-managed translations
- Tests: Node test runner via `tsx --test` for `gpx`, Vitest for `website`
- Lint and formatting: ESLint and Prettier
- Infrastructure and deployment: Azure Static Web Apps, Bicep, GitHub Actions with OIDC

Read the shared docs before making non-trivial changes:

- `.github/docs/agents/shared.md`
- `.github/docs/agents/gpx.md`
- `.github/docs/agents/website.md`
- `.github/docs/agents/infra.md`

For small, localized edits, read only the scoped doc that matches the touched area. For larger changes, start with `shared.md`, then the relevant package or infra doc.

## Quick Rules

- Use the root pnpm workspace. Agents should use `pnpm`, never `npm`, for install, test, lint, build, or script commands.
- Do not add `package-lock.json` files or package-local lockfiles.
- Prefer scoped commands like `pnpm --dir gpx test` and `pnpm --dir website lint`.
- Prefer the narrowest validation that proves the change. Run broader package checks when touching shared behavior, build config, or cross-package interfaces.
- Do not treat `website` as a server-rendered app. It uses the SvelteKit static adapter.
- Do not add `svelte-check` to automated flows unless explicitly asked. The repo has known baseline failures outside normal task scope.
- Treat translation content as Crowdin-managed unless the task is explicitly about localization.
- Validate Bicep changes with `az bicep build --file infra/main.bicep --stdout > /dev/null`.
- Respect the current CI design: one workflow, `.github/workflows/frontend-ci.yml` at the monorepo root, builds the website once, uploads the artifact, and deploys from that artifact.
- If a command fails, report the exact command and the relevant failure. Do not substitute npm, Jest, Mocha, ts-node, or SSR assumptions to work around repo-specific tooling.

## How To Navigate

- For GPX parsing, types, XML handling, and tests: read `.github/docs/agents/gpx.md`.
- For Svelte components, state management, routing, i18n, and build scripts: read `.github/docs/agents/website.md`.
- For Azure deployment, GitHub Actions, and environment variables: read `.github/docs/agents/infra.md`.

## Editing Defaults

- Prefer minimal changes that match the surrounding style.
- Prefer shared functions rather than duplicating code, look at what is already available.
- Keep ESM and TypeScript settings intact.
- Avoid broad refactors unless the task requires them.
- If a change spans both packages, confirm the interface between `website` and `gpx` instead of patching one side blindly.
- Do not edit `gpx/` without explicit user permission unless the task directly requires GPX library behavior changes.
- Avoid changing generated outputs, build artifacts, locale JSON, translated docs, or deployment-managed files unless the task is directly about them.
- Preserve existing Svelte 5 patterns in nearby code; do not introduce stores, effects, or abstractions before checking `website/src/lib/logic/` and existing components.
- For persisted browser data such as IndexedDB or `settings.libraryData`, add normalization or migration logic instead of assuming all users have fresh data.

## Verification Shortcuts

- GPX library changes: `pnpm --dir gpx lint`, `pnpm --dir gpx test`, and `pnpm --dir gpx build` when exports or build output are affected.
- Website logic or UI changes: `pnpm --dir website lint` plus targeted tests when available; use `pnpm --dir website build` for route, config, static output, or i18n changes.
- Infra changes: `az bicep build --file infra/main.bicep --stdout > /dev/null`.
- Dependency changes: use `pnpm install` from the root and keep only the root `pnpm-lock.yaml`.
