# Design

## Context

El repo usa ESLint 9 (flat config `eslint.config.mjs` con `eslint.configs.recommended` + `typescript-eslint` strict/stylistic + `consistent-type-imports` + `no-unused-vars`) y Prettier 3 (`.prettierrc`, `.prettierignore`). Cada paquete (`shared`, `sdk`, `cli`, `mcp`, `mock`) ejecuta `eslint src/` vía `turbo run lint`; `pnpm format`/`format:fix` usan `prettier --check .`/`--write .`; `lint-staged` en pre-commit usa `prettier --write --ignore-unknown`.

Dos scripts dependen de la **API programática** de Prettier y no solo del CLI:

- `scripts/codes-generate/generate.mjs`: `format` + `resolveConfig` para escribir los catálogos TS en `shared/src/generated/` (R6 de `codes-generation`: escribir solo tras formatear con éxito).
- `scripts/codes-extract/codes-extract.test.mjs`: `format` + `resolveConfig` para normalizar `codes.json` (commiteado vs. regeneración fresca) y compararlo byte a byte (test de freshness).

Motivación y alcance: ver `proposal.md` — Why / What Changes. El objetivo es reducir el tiempo de CI (issue #147) adoptando un binario único Rust, sin cambiar comportamiento observable del sistema, salvo el requisito de `codes-extraction` que nombra explícitamente `.prettierrc` como formateador (requiere delta MODIFIED).

## Goals / Non-Goals

**Goals:**

- Que `pnpm verify`, `turbo run lint`, `pnpm format` y el pre-commit usen Biome como única herramienta de lint + format.
- Config `biome.json` con cobertura equivalente a la config actual de ESLint + Prettier.
- Preservar los gates existentes (`spec:verify`, `spec:generate` + `git diff`, tests de freshness de `codes.json`).
- Eliminar `eslint`, `@eslint/js`, `typescript-eslint`, `prettier` del `package.json` y sus configs.

**Non-Goals:**

- No cambiar la matriz de Node del job `packages` (22/24) ni añadir paths filters (fuera de alcance del issue #147, listado como optimizaciones separadas).
- No optimizar el build de `tsup` ni los tests.
- No cambiar la lógica de negocio ni los tests existentes.
- No ejecutar reglas **type-aware** de `typescript-eslint` (el repo no las usa hoy; `projectService` está configurado pero ningún set strict/stylistic las exige).

## Decisions

**D1 — Adoptar Biome como herramienta única de lint + format.**
`@biomejs/biome` como devDependency. Un solo binario Rust reemplaza cuatro dependencias npm (`eslint`, `@eslint/js`, `typescript-eslint`, `prettier`), reduciendo instalación, procesos y tiempo de lint/format.
_Alternativa descartada_: mantener ESLint + Prettier y solo añadir Biome (fase de transición del issue). Se descarta para el estado final porque duplica costos; la transición se hace como fase del plan de migración (migración con verificación dual), no como estado permanente.

**D2 — Generar `biome.json` con `biome init` + `biome migrate eslint` + `biome migrate prettier` y ajustar manualmente.**
Crear primero la config con `biome init` (o `biome init --jsonc` si se elige `biome.jsonc`), y luego mergear las reglas de ESLint con `biome migrate eslint --write` desde `eslint.config.mjs` y el formato de Prettier con `biome migrate prettier --write` desde `.prettierrc`/`.prettierignore` (importa indentStyle, lineWidth, comillas, trailingComma, endOfLine e ignores); revisar línea por línea:

- `eslint.configs.recommended` → sección `rules` de Biome (errores de `correctness`, `suspicious`, `style`, `complexity`).
- `consistent-type-imports` → `style/useImportType`.
- `no-unused-vars` → `correctness/noUnusedVariables` con `argsIgnorePattern: "^_"` / `varsIgnorePattern: "^_"` (vía opciones equivalentes).
- Reglas de `typescript-eslint` strict/stylistic sin equivalente directo → documentarlas en **este design.md** (la config `biome.json` no admite comentarios) o aceptar la regla Biome más cercana; ninguna es crítica para el comportamiento. Las supresiones en código usan `// biome-ignore lint/<grupo>/<regla>`, no `eslint-disable`.
- Alcance de archivos: hoy `eslint.config.mjs` ignora `**/*.js` y `**/*.mjs` (no se lintan), pero Prettier sí los formatea. Para mantener paridad: `files.includes` base `["**"]` con negaciones `!` (dist, coverage, .turbo, .claude, pnpm-lock.yaml, `!openspec/changes/archive/**` para no reflowear el histórico; `node_modules` no necesita exclusión porque Biome lo ignora siempre); `linter.includes: ["**", "!**/*.js", "!**/*.mjs"]` (excluye JS/MJS del lint); `formatter.includes` **sin restringir** (o `["**"]`) para que los `.js`/`.mjs` sigan formateándose. Un includes de herramienta no puede re-incluir lo que `files.includes` excluye, por eso las exclusiones de directorios van solo en `files.includes`. Además, `vcs: { enabled: true, clientKind: "git", useIgnoreFile: true }` respeta `.gitignore` (cubre p.ej. `packages/sdk/reports/`); `vcs.enabled` debe estar en `true` (default `false`) para que `useIgnoreFile` actúe.
- Assist: `assist.enabled: false` para mantener paridad con ESLint (no reorganizar imports ni aplicar acciones assist en `biome check`).
- Formato: `formatter` top-level solo acepta `indentStyle "space"`, `indentWidth 2`, `lineWidth 100` y `lineEnding "lf"`. Las claves de semi, comillas y trailing commas **no** pertenecen a `formatter` (abortarían con "unknown key"); viven en `javascript.formatter` como `semicolons`, `quoteStyle` y `trailingCommas` — las importa `biome migrate prettier --write`, y se verifican como `semicolons: "always"`, `quoteStyle: "double"`, `trailingCommas: "all"`. La salida de Biome puede diferir de Prettier en casos límite; se acepta y se fija regenerando los artefactos.
  _Alternativa descartada_: configurar Biome solo para format y mantener ESLint para lint. Se descarta porque el objetivo es un solo binario.

**D3 — Reemplazar los puntos de invocación.**

- `package.json` root: `format: "biome format ."`, `format:fix: "biome format --write ."` — `format` solo verifica formato (no lint), igual que `prettier --check` hoy; el lint corre en `turbo run lint`.
- Paquetes (`shared`, `sdk`, `cli`, `mcp`, `mock`): `lint: "biome check src/"` — se usa `check` (lint + formato) y no `lint` porque verifica también el formato dentro de cada paquete; con `assist.enabled: false` no reorganiza imports. La duplicación con `pnpm format` es aceptable y se documenta en la tarea 3.2.
- `turbo.json`: la tarea `lint` queda igual en `dependsOn: ["^build"]`, pero los scripts de cada paquete apuntan a Biome.
- `scripts/verify.mjs`: el paso `["format"]` se mantiene como `pnpm format` (ahora `biome format`).
- `lint-staged`: `"*": "biome format --write --no-errors-on-unmatched --files-ignore-unknown=true"` — solo formato, preservando la semántica actual del hook (hoy `prettier --write`); no aplica fixes de lint. `--no-errors-on-unmatched` es necesario porque un commit que solo incluya archivos excluidos (p.ej. `pnpm-lock.yaml`) no debe bloquear el hook.
- Eliminar `eslint.config.mjs`, `.prettierrc`, `.prettierignore`; los patrones de `.prettierignore` (dist, coverage, .turbo, .claude, pnpm-lock.yaml) pasan a `files.includes` de `biome.json` como negaciones `!` tras el base `["**"]`, con `files.ignoreUnknown: true` y `vcs: { enabled: true, clientKind: "git", useIgnoreFile: true }` (en Biome 2 no existe `files.ignore`).

**D4 — Reescribir los scripts que usan la API de Prettier para usar Biome CLI.**
En lugar de mantener Prettier como dependencia residual (lo cual dejaría dos formateadores con configs que pueden divergir), se reescriben:

- `scripts/codes-generate/generate.mjs`: en lugar de `prettier.format`, invocar `biome format --stdin-file-path=<ruta>` (spawn) pasando el contenido por stdin y capturando stdout (Biome no tiene `--stdout <file>`); la CLI resuelve la configuración desde el `biome.json` local según la ruta (o `--config-path`/cwd del repo), sin leer `biome.json` a mano. El wrapper debe comprobar `status !== 0`, capturar `stderr` y lanzar antes de escribir, conservando R6 ("escribir solo tras formatear con éxito").
- `scripts/codes-extract/codes-extract.test.mjs`: misma sustitución para normalizar `codes.json` antes de la comparación byte a byte. El test de freshness se conserva íntegro; solo cambia el motor de normalización.
  _Alternativa descartada_: mantener `prettier` solo para estos dos scripts. Se descarta para no conservar una dependencia y una config muerta; el costo de reescribir es bajo (dos call sites) y el test ya encapsula la normalización.
  _Riesgo asociado_: si la salida de Biome difiere de Prettier en `codes.json` o los catálogos, esos artefactos se regeneran una vez en el mismo change (ver D5) y el test de freshness pasa de inmediato.

**D5 — Regenerar artefactos y reformatear el árbol completo con Biome.**
El commit de migración incluye (a) la regeneración de `shared/src/generated/` y `packages/sdk/schemas/codes.json` (`pnpm spec:generate` y `pnpm codes:extract`) para que esos artefactos coincidan con el formateador nuevo y el `git diff` del candado de `verify` quede limpio, y (b) el reformateo completo del resto del árbol con `pnpm exec biome format --write .` (directo, sin depender aún de `pnpm format:fix`) + revisión del diff + commit, porque `pnpm format` verifica todo el repositorio (TS, JSON, Markdown, YAML; p.ej. `manifest.json`) y cualquier diferencia de motor haría fallar `pnpm verify`. Esto concentra el diff de formato en un solo PR.

**D6 — Mantener `typecheck` con `tsc`.**
Biome no hace typecheck; el pipeline existente `pnpm verify` / `turbo run typecheck` conserva `tsc --noEmit`. No hay cambio aquí.

## Risks / Trade-offs

- [Cobertura de reglas incompleta: alguna regla strict/stylistic sin equivalente exacto en Biome] → Mitigación: `biome migrate eslint` + revisión manual; listar las reglas aceptadas/descartadas en este design.md (la config no admite comentarios); la fase de verificación dual (ejecutar ESLint y Biome en paralelo antes del merge) confirma que no se pierde ningún check que hoy pase.
- [Diff masivo de reformateo al cambiar de motor] → Mitigación: cambio dedicado + regeneración de artefactos y reformateo completo del árbol (D5); `git diff --stat` revisable; no intercalar con cambios funcionales.
- [Biome formatea distinto `codes.json`/catálogos y rompe el test de freshness] → Mitigación: D4 + D5 en el mismo change; el test se ejecuta en CI y pasa si la normalización es consistente.
- [Reglas type-aware no soportadas] → No aplica hoy (D1 Non-Goals); si en el futuro se requieren, se documenta que `tsc` y `typecheck` siguen cubriendo la verificación de tipos.
- [Biome no soporta algún archivo (p.ej. ciertos JSON/`pnpm-lock.yaml`)] → Mitigación: `files.includes` con negación `!` y `files.ignoreUnknown: true` en `biome.json`; `--files-ignore-unknown` en lint-staged.
- [Alcance de `.js`/`.mjs` cambia] → Hoy `eslint.config.mjs` ignora `**/*.js` y `**/*.mjs`, pero Prettier los formatea. Mitigación: `files.includes` base `["**"]` con negaciones solo para directorios; `linter.includes` excluye `**/*.js`/`**/*.mjs`; `formatter.includes` sin restringir (D2), manteniendo paridad con el comportamiento actual.
- [`biome check` impone assist (organizeImports)] → `biome init` habilita `assist.actions.source.organizeImports: "on"`, y `biome check` verifica assist por defecto, algo que ESLint no exigía. Mitigación: `assist.enabled: false` (D2/D3); la verificación dual compara `eslint` contra `biome lint` (que no incluye assist) y `biome format` aparte.
- [Versión de Biome vs Node 22/24] → Biome es binario nativo; se fija la versión exacta (`@biomejs/biome@2.6.10`) en `package.json` (devDependency exacta) y se valida en las dos matrices de CI.

## Migration Plan

0. **Planning**: crear el delta MODIFIED de `codes-extraction` (formateador `.prettierrc` → Biome) en `specs/codes-extraction/spec.md` (vía `/opsx-continue`).
1. Añadir `@biomejs/biome@2.6.10`, ejecutar `biome init` + `biome migrate eslint --write` + `biome migrate prettier --write` (D2); `pnpm install` normal (sin `--frozen-lockfile`) y commitear `pnpm-lock.yaml`.
2. Reescribir los scripts de códigos (D4) y regenerar artefactos (`shared/src/generated/` con `spec:generate`, `codes.json` con `codes:extract`).
3. Migrar invocaciones (D3): scripts de paquetes (incl. `mock`), root, `turbo.json` implícito, `verify.mjs`, `lint-staged` (con `--no-errors-on-unmatched`).
4. **Reformatear el árbol completo** con `pnpm exec biome format --write .` + revisión del diff + commit (D5 parte b). Debe ir **después** del paso 3 para que el hook de pre-commit (ya Biome) no revierta el formato.
5. **Verificación dual** (transición): ejecutar `eslint` (lint) y `biome lint` sobre el mismo árbol, y `biome format` por separado; comparar reportes y tiempos; resolver discrepancias antes de eliminar ESLint.
6. Eliminar `eslint`, `@eslint/js`, `typescript-eslint`, `prettier`, configs y `.prettierignore`; limpiar las directivas `eslint-disable` del código fuente; actualizar `CONTRIBUTING.md`, `AGENTS.md` y las referencias funcionales a eslint en `docs/` (p.ej. `docs/forge-reachability-audit.md`).
7. `pnpm verify` completo en local (incluye `spec:verify`, `spec:generate`, `test:properties`, `test:packages`, `test:scripts`) antes de mergear.
8. Observar tiempos de CI tras el merge; comparar con baseline del issue #147 (~5.3 min por PR) y verificar el umbral definido en la tarea 6.2.

**Rollback**: revertir el commit de migración (los cambios están aislados en un solo change); no hay cambios de datos ni de comportamiento público.

## Open Questions

- Ninguna que afecte specs, enfoque o desglose de tareas. La elección exacta de reglas de Biome (D2) se resuelve durante la implementación comparando reportes con ESLint; no cambia el enfoque.
