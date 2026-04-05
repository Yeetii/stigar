# Website Notes

## Scope

`website/` is a SvelteKit application using the static adapter. It contains the UI, IndexedDB-backed client state, route handling, docs content, and build-time scripts.

## Important Files And Directories

- `website/src/routes/`: SvelteKit routes, including `[[language]]`
- `website/src/lib/components/`: UI components
- `website/src/lib/logic/`: app behavior and state transitions
- `website/src/lib/stores/`: shared reactive state
- `website/src/lib/scripts/`: build-time TSX scripts for manifests and sitemap
- `website/src/lib/config.ts` and `website/src/lib/runtime-config.ts`: runtime URL configuration
- `website/src/locales/`: locale JSON files

## Conventions

- Stay within SvelteKit static-site constraints.
- Reuse existing logic modules and components before adding new abstractions.
- Respect the current i18n route structure and locale-loading behavior.
- Keep build-time behavior in scripts instead of embedding it in runtime components.
- Follow the existing Prettier and ESLint style instead of hand-formatting.

## Commands

```bash
pnpm --dir website lint
pnpm --dir website test
pnpm --dir website build
pnpm --dir website dev
```

## Traps

- Do not assume SSR or server persistence.
- `pnpm --dir website check` is useful locally but not a normal CI gate here.
- Translation files and translated docs are usually Crowdin-managed.
- Route and locale changes can affect SEO metadata and `hreflang` generation.

## When Editing State Or Data Flow

- Check `website/src/lib/logic/` before introducing new stores.
- Be careful with IndexedDB schema assumptions.
- Keep undo/redo and patch-based flows intact if touching file-state logic.
