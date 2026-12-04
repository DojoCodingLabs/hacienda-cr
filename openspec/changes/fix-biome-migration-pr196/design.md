# Design

## Context

Ver `proposal.md` — Why. Estado actual verificado: la rama `chore/replace-eslint-with-biome` no está detrás de `origin/main` (main es ancestro), pero el commit `1aa5737` conservó hunks del base viejo (`66cc5a2`, 9-nov) en 5 archivos, revirtiendo cambios de #155/#153/#174/#169/#164/#154/#116. `biome.json` quedó con `noUnusedExpressions: "off"` explícito y sin `useImportType`, `noUnusedImports`, `noDynamicDelete`. `pnpm-workspace.yaml` incluye `minimumReleaseAgeExclude` de `@biomejs/*@2.6.10` que ya no hace falta (publicado 2026-12-03T09:22Z; gate 24 h).

## Goals / Non-Goals

**Goals:**

- Dejar el PR #196 mergeable: 5 archivos restaurados desde `main` con solo las líneas intencionales de Biome.
- Cerrar la paridad de lint con `eslint.config.mjs` (recommended + typescript-eslint strict/stylistic) sin reglas perdidas en silencio.
- Eliminar `minimumReleaseAgeExclude` de `@biomejs/*` y mantener `typed-rest-client>qs@6.16.1`.
- Hacer portable a Windows la invocación del binario Biome en los scripts de catálogos.
- `pnpm verify` local y CI verdes al final.
- Incluir una guardia anti-regresión para que los 5 archivos no reintroduzcan hunks del base viejo.

**Non-Goals:**

- No rehacer la migración a Biome ni cambiar la versión de Biome (se mantiene `2.6.10`, ya validada por CI).
- No cambiar comportamiento de runtime, API pública ni contrato de datos.
- No incorporar el commit local `872f89b` (archivo de changes OpenSpec ajenos) en este PR.
- No optimizar build/tests (fuera de alcance).

## Decisions

**D1 — Restaurar los 5 archivos desde `main` y re-aplicar solo la intención Biome.**
La rama no requiere rebase (main es ancestro), pero el contenido quedó viejo. Procedimiento por archivo: tomar la versión de `origin/main` y re-aplicar únicamente los hunks intencionales:

- `.github/workflows/ci.yml`: dejar `pull_request` sin `branches` y con el comentario de stacked PRs (estado de #155); conservar el reformateo de espacios `[ main ]`/`[ opened, ... ]` que hizo Biome (cosmético, no funcional).
- `pnpm-workspace.yaml`: restaure `typed-rest-client>qs: 6.16.1`; eliminar el bloque `minimumReleaseAgeExclude` (la restauración del override requiere regenerar `pnpm-lock.yaml` con `pnpm install`; ver paso 4 del Migration Plan).
- `AGENTS.md` / `CONTRIBUTING.md`: restaurar Node `22.22.1+`, links (Support matrix, Roadmap, 0.14.0) y estado de Forge; conservar solo los párrafos de Biome añadidos.
- `docs/forge-reachability-audit.md`: restaurar las actualizaciones 2026-10-23 y 2026-11-26 y el status; conservar únicamente el cambio de `eslint` → `biome lint` en el bloque de comandos y la frase que lo acompaña (`scoped ESLint pass` → `scoped Biome lint pass`).

Verificación: para cada archivo, `git diff origin/main...HEAD -- <archivo>` debe mostrar **únicamente la allowlist de diferencias intencionales**: formato Biome (espaciado de arrays, párrafos nuevos) para `ci.yml`/`AGENTS.md`/`CONTRIBUTING.md`/forge-doc, y para `pnpm-workspace.yaml` la restauración de `qs@6.16.1`, la eliminación de `minimumReleaseAgeExclude` y el espaciado Biome. Cualquier otra línea = contaminación del base viejo. _Alternativa descartada_: revertir completo y rehacer — introduce ruido y riesgo de perder ajustes ya revisados.

**D2 — Paridad de lint: activar `useImportType`, `noUnusedImports`, `noUnusedExpressions`, `noDynamicDelete`.**
Confirmado sobre el árbol actual (Biome 2.6.10):

- `style/useImportType`: 1 diagnóstico (safe fix) en `packages/sdk/src/signing/document-verifier.ts` → aplicar el fix.
- `correctness/noUnusedImports`: 0 diagnósticos → activar sin cambios de código.
- `suspicious/noUnusedExpressions`: 0 diagnósticos → activar (hoy está `"off"` explícito).
- `nursery/noDynamicDelete`: 3 ocurrencias (`document-generator.ts` x2, `config-manager.ts` x1). Es una regla de nursery (inestable). Decisión: activarla y preservar el comportamiento actual con `// biome-ignore lint/nursery/noDynamicDelete: <motivo>` en los 3 sitios (requiere motivo tras los dos puntos; Biome 2.6.10 rechaza la directiva sin él; misma semántica que los `eslint-disable` que se eliminaron). _Alternativa considerada_: refactor de `config-manager.ts` para evitar delete dinámico (reconstruir objeto) — más invasivo y cambia código de producción sin beneficio observable; se descarta en este change.
  _Riesgo_: al ser nursery puede cambiar en versiones futuras de Biome; mitigación: versión exacta `2.6.10` ya fijada y supresiones localizadas.

**D3 — Eliminar `minimumReleaseAgeExclude` manteniendo `@biomejs/biome@2.6.10`.**
El gate de pnpm (`minimumReleaseAge: 1440` min) ya no aplica a `2.6.10` (>24 h). _Alternativa considerada_: fijar `2.6.9` (24-nov) — no aporta beneficio y obliga a reinstalar; se descarta.

**D4 — Invocación portable del binario Biome en scripts de catálogos.**
`scripts/codes-generate/generate.mjs` y `scripts/codes-extract/codes-extract.test.mjs` usan `node_modules/.bin/biome` vía `spawnSync`. En Windows ese archivo es un shim de shell y Node no puede ejecutar `.cmd` con `spawnSync`/`execFileSync` sin `shell: true`; `shell: true` con argumentos reconstruidos reabre riesgo de inyección. Decisión: invocar el **entry JS del paquete** con `process.execPath`, que resuelve el binario nativo de plataforma internamente y mantiene `shell: false`: `spawnSync(process.execPath, [require.resolve("@biomejs/biome/bin/biome"), "format", ...])`. El helper común vive en `scripts/lib/biome-bin.mjs` y se importa desde ambos scripts. CI corre solo en Linux (runner ubuntu), pero el repo documenta desarrollo en Windows (`CONTRIBUTING.md`), así que el fix evita regresión local. _Alternativa descartada_: `shell: true` global o `cmd.exe /d /s /c` con quoting manual — reabre inyección de argumentos y es frágil; el entry JS es la vía soportada por el paquete.

**D5 — Mantener el commit `872f89b` fuera de este PR.**
No pushear `872f89b` (archiva `modularize-pr-132` y `sync-stack-and-modularize-pr123`) en esta rama; si se quiere publicar, usar un PR separado. Mantener la rama en `d783865` + fixes.

## Risks / Trade-offs

- [Regla nursery `noDynamicDelete` inestable] → MITIGACIÓN: versión exacta `2.6.10`, supresiones localizadas, sin refactor de producción.
- [`useImportType` en decoradores/patrones donde el tipo se usa como valor en runtime] → MITIGACIÓN: el repo es TypeScript plano sin decoradores (se verificó); fix safe aplicado y `turbo run typecheck`/tests cubren.
- [Restauración manual de archivos puede reintroducir divergencia si `main` avanza] → MITIGACIÓN: fetch previo, verificación con `git diff origin/main...HEAD` por archivo (solo intención Biome).
- [Eliminar `minimumReleaseAgeExclude` podría fallar un install fresco si el registro aún no madura] → MITIGACIÓN: `2.6.10` > 24 h; además `--frozen-lockfile` usa el lockfile existente.
- [Windows no cubierto por CI] → MITIGACIÓN: helper basado en el entry JS del paquete (`process.execPath` + `require.resolve`); validación manual opcional en Windows; CI Linux sigue siendo el gate.
- [Regresión repetida: una rama futura vuelve a introducir hunks de un base viejo] → MITIGACIÓN: guardia anti-regresión en CI que verifica que los 5 archivos solo difieren de `origin/main` en la allowlist de D1 (ver tasks 6.1).
- [El reviewer puede exigir mantener `minimumReleaseAgeExclude` si prefiere un margen mayor] → MITIGACIÓN: es non-blocking; se documenta en el PR que `2.6.10` ya supera el gate.

## Migration Plan

1. `git fetch origin`; verificar que `origin/main` es ancestro (sin rebase necesario).
2. Aplicar D1 (restaurar 5 archivos desde `main` + re-aplicar intención Biome) y D5 (no tocar `872f89b`).
3. Aplicar D2: editar `biome.json` (activar 4 reglas), correr `biome lint --only=style/useImportType --write` (fix safe), añadir `biome-ignore` en los 3 sitios de delete dinámico; `pnpm exec turbo run lint` verde.
4. Aplicar D3 y regenerar lockfile: quitar bloque `minimumReleaseAgeExclude` y restaurar `typed-rest-client>qs: 6.16.1`; ejecutar `pnpm install` (no frozen) para regenerar `pnpm-lock.yaml` (el override registrado cambia), commitearlo, y verificar después `pnpm install --frozen-lockfile`.
5. Aplicar D4: helper de binario en ambos scripts; `pnpm test:scripts` pasa.
6. `pnpm verify` completo local (spec:verify, spec:generate, format, lint, typecheck, build, tests).
7. Push de la rama (sin `872f89b`); confirmar checks `ci`/`packages` verdes; actualizar el body del PR con la evidencia y marcar resueltos los puntos del review.
8. Solicitar re-review.

**Rollback**: `git revert` de los commits de fix (cambios aislados a tooling/CI/docs); sin impacto de datos ni contrato.

## Open Questions

- Ninguna que afecte specs, enfoque o desglose de tareas. La decisión de habilitar `noDynamicDelete` (nursery) vs. dejarla desactivada es un trade-off de paridad ya resuelto en D2 y puede revisarse en el PR.
