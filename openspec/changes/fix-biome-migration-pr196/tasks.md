# Tasks

## 1. Restaurar archivos contaminados desde main

- [x] 1.1 Ejecutar `git fetch origin` y verificar que `origin/main` es ancestro de HEAD (`git merge-base --is-ancestor origin/main HEAD` → true), sin necesitar rebase.
- [x] 1.2 Restaurar desde `origin/main` en `.github/workflows/ci.yml` el bloque `pull_request` sin `branches` y con el comentario de stacked PRs, conservando el reformateo cosmético de espacios de Biome (`[ main ]`, `[ opened, ... ]`); verificar que `git diff origin/main...HEAD -- .github/workflows/ci.yml` muestra únicamente diferencias cosméticas de espacio en arrays (allowlist de D1).
- [x] 1.3 Restaurar `"typed-rest-client>qs": "6.16.1"` en `pnpm-workspace.yaml` y eliminar el bloque `minimumReleaseAgeExclude`; verificar que `grep -n "6.16.0\|minimumReleaseAgeExclude" pnpm-workspace.yaml` sale vacío; ejecutar `pnpm install` (no frozen) para regenerar `pnpm-lock.yaml` (el override registrado cambia), commitearlo, y verificar después que `pnpm install --frozen-lockfile` pasa.
- [x] 1.4 Restaurar en `AGENTS.md` y `CONTRIBUTING.md` la línea de Node `22.22.1+` (coherente con `engines.node`), los links a Support matrix/Roadmap/0.14.0 y el estado real de Forge, conservando solo los párrafos de Biome añadidos; verificar que `git diff origin/main...HEAD -- AGENTS.md CONTRIBUTING.md` muestra únicamente los párrafos de Biome (allowlist de D1) y que las notas documentadas coinciden con `package.json` (`node >=22.22.1`).
- [x] 1.5 Restaurar en `docs/forge-reachability-audit.md` las actualizaciones 2026-10-23 y 2026-11-26 y la línea de status, conservando solo el cambio `eslint` → `biome lint` en el bloque de comandos y la frase que lo acompaña (`scoped ESLint pass` → `scoped Biome lint pass`); verificar que `git diff origin/main...HEAD -- docs/forge-reachability-audit.md` muestra únicamente esas dos diferencias funcionales.

## 2. Cerrar la paridad de lint (biome.json)

- [x] 2.1 Activar `style/useImportType` en `biome.json`; verificar que `biome lint --only=style/useImportType packages shared` reporta 1 diagnóstico en `packages/sdk/src/signing/document-verifier.ts`, aplicar el fix seguro (`biome lint --only=style/useImportType --write`) y verificar 0 diagnósticos restantes.
- [x] 2.2 Activar `correctness/noUnusedImports` y `suspicious/noUnusedExpressions` en `biome.json`; verificar que `biome lint --only=correctness/noUnusedImports packages shared` y `biome lint --only=suspicious/noUnusedExpressions packages shared` reportan 0 diagnósticos.
- [x] 2.3 Activar `nursery/noDynamicDelete` y añadir `// biome-ignore lint/nursery/noDynamicDelete: <motivo>` (con motivo tras los dos puntos; Biome rechaza la directiva sin él) en los 3 sitios existentes (`packages/sdk/src/__fixtures__/document-generator.ts` x2 y `packages/sdk/src/config/config-manager.ts` x1); verificar que `biome lint --only=nursery/noDynamicDelete packages shared` reporta 0 diagnósticos y que `grep -rn "noDynamicDelete" packages/` cuenta 3 supresiones.
- [x] 2.4 Verificar paridad global: `pnpm exec turbo run lint` pasa en todo el workspace y `git grep -n "eslint-disable" -- packages shared scripts` sale vacío (usa árbol trackeado; evita ruido de `coverage/`/`dist/` ignorados).

## 3. Supply-chain y overrides

- [x] 3.1 Confirmar que `@biomejs/biome@2.6.10` (publicado 2026-12-03T09:22Z) supera el gate `minimumReleaseAge` (24 h) y que el bloque fue eliminado; verificar que `pnpm install --frozen-lockfile` pasa y que `pnpm audit --prod --audit-level high` sigue con 0 hallazgos (con `qs@6.16.1` en el lockfile).

## 4. Portabilidad Windows de los scripts de catálogos

- [x] 4.1 Crear `scripts/lib/biome-bin.mjs` con un helper que invoque el entry JS de Biome (`spawnSync(process.execPath, [require.resolve("@biomejs/biome/bin/biome"), ...])`, `shell: false`) y usarlo en `scripts/codes-generate/generate.mjs` y `scripts/codes-extract/codes-extract.test.mjs`; verificar que `pnpm test:scripts` pasa y que `node --test scripts/codes-extract/codes-extract.test.mjs` pasa (33/33).
- [x] 4.2 Regenerar artefactos con el helper (`pnpm spec:generate -- --no-extract` y `pnpm codes:extract`) y verificar que `git diff --exit-code -- shared/src/generated packages/sdk/schemas/codes.json` sale vacío (mismo binario, sin cambios de formato).

## 5. Integración y estado del PR

- [x] 5.1 Ejecutar `pnpm verify` completo en local (incluye format, lint, typecheck, build, tests, `spec:verify`, `spec:generate` y freshness de `codes.json`) y verificar salida 0.
- [ ] 5.2 Pushear la rama **sin** el commit `872f89b`: usar `git rebase --onto d783865 872f89b` para descartar el commit de archivo local (o crear una rama nueva desde `d783865` y re-aplicar los fixes), manteniendo `d783865` + fixes; verificar que `gh pr diff 196 --name-only` no incluye `openspec/changes/archive/2026-11-23-modularize-pr-132` ni `2026-12-03-sync-stack-and-modularize-pr123`.
- [ ] 5.3 Confirmar que los checks `ci` y `packages` (Node 22/24) quedan verdes en GitHub Actions, responder/marcar como resueltos los comentarios del review y actualizar el body del PR con la evidencia; solicitar re-review.

## 6. Guardia anti-regresión y cierre del change

- [x] 6.1 Añadir una guardia anti-regresión (check en `pnpm verify` o en el job `ci`) que verifique que los 5 archivos (`ci.yml`, `pnpm-workspace.yaml`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/forge-reachability-audit.md`) solo difieren de `origin/main` en la allowlist definida en design D1; verificar que el check pasa y que falla si se introduce un hunk ajeno.
- [ ] 6.2 Correr `openspec validate fix-biome-migration-pr196 --strict` y commitear los artefactos de este change (`openspec/changes/fix-biome-migration-pr196/`) junto con los fixes del PR (o en un commit separado, según decida el reviewer); verificar que `openspec status --change fix-biome-migration-pr196` muestra 3/3 artefactos completos.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
