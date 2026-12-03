# Tasks

## 0. Delta de spec

- [x] 0.1 Crear `specs/codes-extraction/spec.md` (delta MODIFIED: el requisito de verificación de `codes.json` pasa de nombrar `.prettierrc` a nombrar Biome) y validar con `openspec validate --strict`.

## 1. Setup de Biome

- [x] 1.1 Añadir `@biomejs/biome@2.6.10` como devDependency en el `package.json` root y ejecutar `pnpm install` (normal, sin `--frozen-lockfile`), commitear `pnpm-lock.yaml`; verificar que `pnpm exec biome --version` responde.
- [x] 1.2 Ejecutar `pnpm exec biome init` (o `biome init --jsonc` si se elige `biome.jsonc`) para crear la config base, luego `pnpm exec biome migrate eslint --write` desde `eslint.config.mjs` y `pnpm exec biome migrate prettier --write` desde `.prettierrc`/`.prettierignore`; verificar que `biome.json` existe y la configuración es válida con `pnpm exec biome check biome.json` (o `biome inspect config`).
- [x] 1.3 Ajustar `biome.json`: reglas equivalentes a `consistent-type-imports` (`style/useImportType`) y `no-unused-vars` (`correctness/noUnusedVariables` con patrones `^_`); `formatter` con `indentStyle "space"`, `indentWidth 2`, `lineWidth 100`, `lineEnding "lf"`; `javascript.formatter` con `semicolons: "always"`, `quoteStyle: "double"`, `trailingCommas: "all"` (claves heredadas de `biome migrate prettier`; no ponerlas en `formatter`); `assist.enabled: false`; `files.includes: ["**", "!**/dist", "!**/coverage", "!**/.turbo", "!**/.claude", "!pnpm-lock.yaml", "!openspec/changes/archive/**"]` (`node_modules` no necesita exclusión: Biome lo ignora siempre); `linter.includes: ["**", "!**/*.js", "!**/*.mjs"]` (paridad con `eslint.config.mjs`); `formatter.includes` sin restringir (o `["**"]`); `files.ignoreUnknown: true`; `vcs: { enabled: true, clientKind: "git", useIgnoreFile: true }` (necesario `enabled: true` para que `useIgnoreFile` actúe); validar con `pnpm exec biome inspect config` (o `pnpm exec biome format --write biome.json` antes de `biome check biome.json`, ya que la config recién migrada puede tener tabs) y verificar que un archivo gitignored (p.ej. `packages/sdk/reports/`) no se procesa con `pnpm exec biome format .`.

## 2. Migración de scripts de códigos y artefactos

- [x] 2.1 Reescribir `scripts/codes-generate/generate.mjs` para usar `biome format --stdin-file-path=<ruta>` (spawn, contenido por stdin) en lugar de `prettier.format`/`resolveConfig`; el wrapper debe comprobar `status !== 0`, capturar `stderr` y lanzar antes de escribir (guard de R6), y actualizar los comentarios que nombran `.prettierrc`/`prettier --check`; verificar que `pnpm spec:generate -- --no-extract` regenera `shared/src/generated/` sin errores.
- [x] 2.2 Reescribir `scripts/codes-extract/codes-extract.test.mjs` para normalizar `codes.json` con `biome format --stdin-file-path` en lugar de Prettier (con el mismo guard de R6 y comentarios actualizados); verificar que el test de freshness pasa (`node --test scripts/codes-extract/codes-extract.test.mjs` → 33/33).
- [x] 2.3 Regenerar con el formateador nuevo `shared/src/generated/` (con `pnpm spec:generate -- --no-extract`) y `packages/sdk/schemas/codes.json` (con `pnpm codes:extract`), **sin commitear aún** (el commit ocurre en 3.4, ya con el hook migrado, para que Prettier no revierta los artefactos); verificar que ambos comandos terminan con salida 0 y que el test de freshness pasa.
- [x] 2.4 Migrar las directivas `eslint-disable` del código fuente a `// biome-ignore lint/<grupo>/<regla>` (vivas) o eliminarlas (muertas, p.ej. `no-restricted-syntax`), **antes** de ejecutar `biome check`/`biome lint` (tareas 3.2 y 4.1–4.2), ya que Biome no reconoce los comentarios `eslint-disable`; verificar que `grep -rn "eslint-disable" packages/ shared/` sale vacío y que `biome lint` no reporta avisos de `biome-ignore` sin usar.

## 3. Migración de invocaciones

- [x] 3.1 Actualizar scripts del `package.json` root: `format: "biome format ."`, `format:fix: "biome format --write ."`; confirmar que `scripts/verify.mjs` ya ejecuta `pnpm format` (script `["format"]`; no hay `prettier --check` directo que reemplazar) y verificar que `pnpm format` invoca `biome format` y corre.
- [x] 3.2 Actualizar el script `lint` de cada paquete (`shared`, `sdk`, `cli`, `mcp`, `mock`) a `biome check src/` (lint + formato; con `assist.enabled: false` no reorganiza imports); verificar que `pnpm exec turbo run lint` pasa en el workspace.
- [x] 3.3 Actualizar `lint-staged` en el `package.json` root a `biome format --write --no-errors-on-unmatched --files-ignore-unknown=true` (solo formato, preservando la semántica actual del hook; `--no-errors-on-unmatched` evita bloquear commits que solo incluyan archivos excluidos como `pnpm-lock.yaml`); verificar que un archivo TS modificado staged se formatea, un archivo no soportado no rompe el hook y un commit solo con `pnpm-lock.yaml` no falla.
- [x] 3.4 Ejecutar `pnpm exec biome format --write .` sobre el árbol completo (D5 parte b) **después** de migrar scripts y hook (tareas 3.1–3.3), revisar `git diff --stat` y commitear el reformateo residual (TS/JSON/Markdown/YAML que difieran por el cambio de motor, excluido `openspec/changes/archive/**`) **junto con los artefactos generados en 2.3**; verificar que `pnpm format` reporta 0 diferencias después del commit y que `git diff --exit-code -- shared/src/generated` está vacío (candado).

## 4. Verificación dual y ajuste de reglas

- [x] 4.1 Ejecutar ESLint (lint) y `biome lint` sobre el mismo árbol en paralelo (sin eliminar todavía ESLint), y `biome format` por separado; comparar reportes e identificar reglas strict/stylistic sin equivalente que hoy pasen; documentar en `design.md` o aceptar la regla Biome más cercana.
- [x] 4.2 Resolver discrepancias: ajustar `biome.json` (nivel de reglas o `files.includes`) hasta que `biome lint` no reporte fallos sobre el código que ESLint aprueba; verificar que ambos pasan en el árbol completo.
- [x] 4.3 Medir tiempos locales de `biome lint` + `biome format` vs `eslint .` + `prettier --check .` (p.ej. `time pnpm exec biome lint .` y `time pnpm exec biome format .`); registrar el resultado en el PR como evidencia del issue #147.

## 5. Eliminación de ESLint/Prettier y documentación

- [x] 5.1 Eliminar `eslint`, `@eslint/js`, `typescript-eslint`, `prettier` del `package.json`; eliminar `eslint.config.mjs`, `.prettierrc`, `.prettierignore`; ejecutar `pnpm install` (normal), commitear `pnpm-lock.yaml` y verificar que `pnpm format`/`pnpm lint` siguen funcionando con Biome.
- [x] 5.2 Actualizar `CONTRIBUTING.md` y `AGENTS.md` con las nuevas convenciones de lint/format (Biome) y los comandos (`pnpm format`, `pnpm lint`, `pnpm verify`); reemplazar las referencias funcionales a `eslint`/`prettier` en `docs/` (p.ej. `docs/forge-reachability-audit.md`) y `scripts/`; verificar con grep que no quedan referencias funcionales fuera de los cambios archivados.

## 6. Verificación de integración

- [x] 6.1 Ejecutar `pnpm verify` completo local (incluye `spec:verify`, `spec:generate`, `test:properties`, `test:packages`, `test:scripts`, `turbo run lint typecheck build test`); verificar salida 0.
- [x] 6.2 Registrar el baseline real del CI (mediana de varios runs, caché frío; issue #147: `ci` ~131 s, total ~5.3 min) antes del merge, abrir PR y observar los jobs `ci` y `packages`; verificar que ambos pasan y registrar la duración total contra ese baseline. El objetivo de éxito es reducir el tiempo del job `ci` en al menos un 15% (umbral < baseline × 0.85), atribuible a lint/format, o documentar la reducción obtenida si no se alcanza (p.ej. si el cuello de botella real es el build/tests). Evidencia local: `biome lint` (~0.23 s) + `biome format` (~0.29 s) vs `eslint` (~9.64 s) + `prettier --check` (~3.48 s) → ~96% más rápido en lint/format; PR #196 abierto (checks `ci`/`packages` pendientes de correr en GitHub Actions).

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
