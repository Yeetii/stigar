# stigar

stigar brings peak discovery, route planning, and GPX editing into a single browser-based map workspace.

## Development

The code is split into two parts:

- `gpx`: a Typescript library for parsing and manipulating GPX files,
- `website`: the website itself, which is a [SvelteKit](https://kit.svelte.dev/) application.

You will need [Node.js](https://nodejs.org/) to build and run these two parts.

### Building the `gpx` library

```bash
pnpm install
cd gpx
pnpm build
```

### Running the website

To be able to load the map, you will need to create your own <a href="https://cloud.maptiler.com/auth/widget?next=https://cloud.maptiler.com/maps/" target="_blank">MapTiler key</a> and store it in a `.env` file in the `website` directory.

```bash
pnpm install
cd website
cp .env.example .env
pnpm dev
```

The website also supports these optional public variables:

- `PUBLIC_API_URL` to point the frontend at a different backend API.
- `PUBLIC_SITE_URL` to define the canonical production URL for non-browser build contexts.
- `PUBLIC_STRAVA_CLIENT_ID` to override the Strava client ID.
- `PUBLIC_GARMIN_ALLOWED_USER_IDS` to set the comma-separated user IDs allowed to use the Garmin integration (defaults to `11908635`). The backend uses the matching `GarminAllowedUserIds` setting.

For Azure Static Web Apps preview environments, the frontend automatically uses the active browser origin for OAuth callback URLs so pull request previews do not stay pinned to the production host.

### Performance Notes

- A slow homepage to `/app` transition in development was traced to `data-sveltekit-reload` links forcing a full page reload into the heaviest route. Using normal SvelteKit navigation with route-code preloading made that transition much faster.
- The root layout previously did work for removed `/help` pages on every navigation. That extra route-level work was removed so `/app` no longer pays for unrelated metadata loading.
- The large JavaScript footprint is not primarily caused by the separate `gpx` package build. The built `gpx` output is small compared with the website client bundle.
- The main bundle weight comes from the `/app` route and its shared chunks, which pull in the map/editor stack, charting, XML parsing, and related UI logic.
- If load performance needs more work later, the highest-value next step is to lazy-load optional `/app` features instead of changing the `gpx` and `website` package split.

## Deployment

The repository includes Azure Static Web Apps infrastructure in `infra/main.bicep` and two GitHub Actions workflows:

- `.github/workflows/ci.yml` runs build, lint, tests, and Bicep validation.
- `.github/workflows/deploy.yml` deploys the Azure Static Web App on `main` and creates pull request preview environments for same-repository PRs.

Keep these GitHub secrets configured for the workflow:

- `AZURE_CLIENT_ID`
- `AZURE_TENANT_ID`
- `AZURE_SUBSCRIPTION_ID`

## Credits

Based on [gpx.studio](https://gpx.studio) — MIT License, Copyright (c) gpx.studio contributors.

Additional open source projects:

- Development:
    - [Svelte](https://github.com/sveltejs/svelte) and [SvelteKit](https://github.com/sveltejs/kit) — seamless development experience
- Design:
    - [shadcn-svelte](https://github.com/huntabyte/shadcn-svelte) — beautiful components
    - [@lucide/svelte](https://github.com/lucide-icons/lucide/tree/main/packages/svelte) — beautiful icons
    - [tailwindcss](https://github.com/tailwindlabs/tailwindcss) — easy styling
    - [Chart.js](https://github.com/chartjs/Chart.js) — beautiful and fast charts
- Logic:
    - [immer](https://github.com/immerjs/immer) — complex state management
    - [Dexie.js](https://github.com/dexie/Dexie.js) — IndexedDB wrapper
    - [fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser) — fast GPX file parsing
    - [SortableJS](https://github.com/SortableJS/Sortable) — creating a sortable file tree
- Mapping:
    - [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) — beautiful and fast interactive map rendering
    - [GraphHopper](https://github.com/graphhopper/graphhopper) — routing engine
    - [OpenStreetMap](https://www.openstreetmap.org) — map data used by most of the map layers, and by the routing engine

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
