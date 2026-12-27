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
- Keep public exports stable unless the task explicitly requires an interface change. Check website consumers before changing exported types, methods, or serialization behavior.
- Prefer behavior-compatible fixes and tests over broad rewrites so future `gpx.studio` updates stay easier to compare.

## Commands

```bash
pnpm --dir gpx lint
pnpm --dir gpx test
pnpm --dir gpx build
```

Run lint and tests for GPX behavior changes. Add the build when touching exports, TypeScript configuration, package output, or code that affects generated `dist` behavior.

## Traps

- Tests use `tsx --test`, not Jest, Mocha, or ts-node.
- `postinstall` runs `pnpm run build`, so installs can change `dist/` behavior.
- Changes in `gpx` often affect `website` through the local file dependency. Check consumers when changing exported behavior.
- XML parsing changes can affect round-tripping, namespaces, extensions, and GPX files produced by other tools. Add or update fixtures/tests when behavior changes.
- Avoid browser globals such as `window`, `document`, `File`, or `Blob` in this package unless already isolated behind a caller-provided interface.
