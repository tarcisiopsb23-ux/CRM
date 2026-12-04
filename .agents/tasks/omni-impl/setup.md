# Setup — omni-impl run

## Repos & target files

### c:/automacoes/C8 Control
- Repo exists: **yes**
- `src/pages/public-dashboard/OmnichannelInboxPage.tsx`: **exists**
- `src/types/settings.ts`: **exists**
- `package.json`: exists

### c:/automacoes/CRM
- Repo exists: **yes**
- `src/types/settings.ts`: **exists**
- `docs/n8n_workflows/n8n_whatsapp_agent.json`: **exists**
- `docs/n8n_workflows/n8n_instagram_agent.json`: **exists**
- `docs/n8n_workflows/n8n_facebook_agent.json`: **exists**

## Package managers

Both repos are the same Vite + React + TS template (`package.json` `name: "maestr-ia-crm"`; identical content).

- Neither `package.json` declares a `packageManager` field.
- Both have `package-lock.json` and no `yarn.lock` / `pnpm-lock.yaml` → **package manager: npm**.

### scripts (identical in both repos)
- `dev`: `vite`
- `build`: `vite build`
- `build:dev`: `vite build --mode development`
- `lint`: `node ./node_modules/eslint/bin/eslint.js .`
- `preview`: `vite preview`
- `test`: `vitest run`
- `test:watch`: `vitest`
- No `typecheck` or `tsc` script in either repo.

## Build / lint / type-check commands

### c:/automacoes/C8 Control
- Lint: `npm run lint` (runs `node ./node_modules/eslint/bin/eslint.js .`).
  - **Caveat:** eslint is NOT installed in `node_modules` here (`node_modules/eslint` is absent), so `npm run lint` will fail until `npm install` is run. Build/test (tsc) tooling is installed.
- Build: `npm run build` (`vite build`)
- Type-check: `node ./node_modules/typescript/bin/tsc -b` — build mode follows the `tsconfig.app.json` + `tsconfig.node.json` project references; `noEmit: true` so no JS is emitted. Verified tsc 5.9.3 resolves and runs.

### c:/automacoes/CRM
- Lint: `npm run lint` (eslint is installed; verified).
- Build: `npm run build`
- Type-check: `node ./node_modules/typescript/bin/tsc -b` (verified tsc 5.8.3). Type-checking only `src/types/settings.ts` in isolation isn't practical because the project uses TS path aliases (`@/* -> ./src/*`) and project references; run the whole-project type-check above, which covers `src/types/settings.ts`.

## JSON validator

- `node` available: **v24.18.0**.
- All three n8n workflow JSON files validated via `JSON.parse` → **OK** (valid JSON).

## Notes
- Both repos use TS project references (`tsconfig.json` → `tsconfig.app.json` + `tsconfig.node.json`); `tsconfig.app.json` has `noEmit: true`, `strict: false`, paths `@/* -> ./src/*`, `include: ["src"]`.
- Recommended type-check invocation (reliable in PowerShell on Windows, avoids the `.bin/tsc` shim quirk): `node ./node_modules/typescript/bin/tsc -b` from each repo root.
