# Shared Repo Notes

## Repository Shape

- Root workspace: `pnpm-workspace.yaml`
- Packages: `gpx/`, `website/`
- Infrastructure: `infra/`
- Automation: `.github/workflows/ci.yml`

## Project Origin

- This repo is based on the open source `gpx.studio` project.
- The `gpx` package in particular should be treated as derived from that upstream codebase.
- When changing shared parsing or data behavior, prefer compatibility and incremental changes over repo-specific rewrites.

## Tech Stack

- Monorepo and package management: pnpm workspace
- Core languages: TypeScript and JavaScript with ESM
- GPX processing: in-repo `gpx` library built with `tsc`
- Frontend app: Svelte 5, SvelteKit, static adapter, Vite
- Styling and component primitives: Tailwind CSS, bits-ui, lucide-svelte
- State and browser storage: Immer and Dexie
- Maps and charts: MapLibre GL, MapTiler, Chart.js
- Documentation and content: mdsvex, locale JSON files, Crowdin translation flow
- Testing: `tsx --test` for `gpx`, Vitest for `website`
- Lint and formatting: ESLint, Prettier, TypeScript type-checking
- Cloud and deploy: Azure Static Web Apps, Bicep, GitHub Actions OIDC deployment

## Commands

Run commands from the repo root unless there is a reason not to.

```bash
pnpm install
pnpm --dir gpx lint
pnpm --dir gpx test
pnpm --dir website lint
pnpm --dir website test
pnpm --dir website build
az bicep build --file infra/main.bicep --stdout > /dev/null
```

## Global Conventions

- Use pnpm, not npm.
- Keep changes minimal and in the style already used nearby.
- Preserve ESM and TypeScript settings.
- Prefer fixing the root cause rather than stacking one-off patches.
- Avoid changing generated, translated, or deployment-managed files unless the task is directly about them.

## Known Traps

- `gpx/package.json` has a `postinstall` build. Installing dependencies can compile `gpx` implicitly.
- `website` has known `svelte-check` baseline failures. Do not expand scope into fixing them unless asked.
- `website` is static. New routes and data flows must remain compatible with prerendered output.
- If you touch infra, validate the Bicep locally.

## Where To Look First

- `gpx/src/` for GPX parsing, types, and library behavior.
- `website/src/lib/logic/` for application behavior and state changes.
- `website/src/lib/components/` for UI edits.
- `website/src/routes/` for route-level behavior.
- `.github/workflows/ci.yml` for CI, artifacts, and deploy behavior.
