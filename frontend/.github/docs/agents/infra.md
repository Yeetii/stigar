# Infra And Deployment Notes

## Scope

Infrastructure is defined with Bicep and deployed to Azure Static Web Apps. GitHub Actions validates code, builds the website once, uploads the artifact, and deploys that artifact.

## Important Files

- `infra/main.bicep`
- `infra/main.bicepparam`
- `.github/workflows/frontend-ci.yml` at the monorepo root
- `website/src/lib/runtime-config.ts`: runtime URL behavior used by deployed and preview environments
- `website/staticwebapp.config.json`: Static Web Apps routing and headers when present

## Workflow Shape

- `validate_and_build`:
    - lints and tests `gpx`
    - lints and tests `website`
    - validates Bicep
    - builds `website`
    - uploads `website/build` as an artifact
- `deploy`:
    - downloads the artifact
    - logs into Azure with OIDC
    - deploys infra on `main`
    - deploys the static site from the artifact
- `close_preview`:
    - closes same-repo pull request preview environments

## Validation

```bash
az bicep build --file infra/main.bicep --stdout > /dev/null
```

Validate Bicep changes locally before finishing. For workflow changes, inspect the affected job dependencies and artifact paths; keep the website build single-sourced from `validate_and_build` unless the task asks for a new deploy shape.

## Traps

- Keep deploy logic aligned with the single-workflow artifact flow. Do not reintroduce a second build path unless asked.
- Use existing repo variables and environment names instead of inventing new ones casually.
- Preview environments depend on the current runtime-config behavior for callback URLs.
- Infra changes should be minimal and validated before finishing.
- Do not add secrets to workflow files or docs. Use GitHub environment variables, repository variables, OIDC, or Azure-managed configuration as already patterned.
- Keep artifact upload/download paths aligned with `website/build`.
- If changing preview deployment behavior, check same-repo PR preview cleanup in `close_preview` too.
