# Copilot Instructions

This is the Stigar monorepo, containing two projects in their own subdirectories:

- `backend/` — .NET 10 API, Hangfire workers, and self-hosted deployment assets.
  Backend-specific Copilot instructions live in `backend/.github/copilot-instructions.md`.
- `frontend/` — pnpm workspace with the `gpx` library, the SvelteKit `website`, and
  Azure Static Web Apps infrastructure. Frontend instructions start at
  `frontend/AGENTS.md` and `frontend/.github/copilot-instructions.md`.

GitHub Actions workflows live at the repository root under `.github/workflows/`:

- `.github/workflows/backend-ci.yml` — backend CI (pull requests).
- `.github/workflows/backend-deploy.yml` — backend self-hosted deploy (main push, path-filtered under `backend/`).
- `.github/workflows/frontend-ci.yml` — frontend CI and Azure Static Web Apps deploy (path-filtered under `frontend/`).

When touching a subdirectory, follow that project's instructions and commands.
