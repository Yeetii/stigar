# GPX Package Notes

## Scope

`gpx/` is a TypeScript ESM library used by the website. It parses GPX XML, models GPX entities, computes statistics, and writes GPX back out.

This package is rooted in the open source `gpx.studio` project. Preserve upstream-style behavior and interfaces when practical.

## Important Files

- `gpx/src/index.ts`: package exports
- `gpx/src/types.ts`: core GPX types and entities
- `gpx/src/io.ts`: XML parsing and serialization
- `gpx/src/statistics.ts`: metrics and calculations
- `gpx/src/simplify.ts`: geometry simplification logic
- `gpx/test/*.test.ts`: tests run through the Node test runner via `tsx`

## Conventions

- Avoid editing unless absolutely necessary, want to preserve chance to pull updates from gpx.studio.
- Before making a change in gpx, ask for permission.
- Keep the package ESM-first.
- Prefer explicit types and exported type aliases over implicit structural assumptions.
- Preserve XML namespace and extension handling when editing parsing code.
- Avoid adding browser-only APIs. This package should stay library-friendly.

## Commands

```bash
pnpm --dir gpx lint
pnpm --dir gpx test
pnpm --dir gpx build
```

## Traps

- Tests use `tsx --test`, not Jest, Mocha, or ts-node.
- `postinstall` runs `pnpm run build`, so installs can change `dist/` behavior.
- Changes in `gpx` often affect `website` through the local file dependency. Check consumers when changing exported behavior.
