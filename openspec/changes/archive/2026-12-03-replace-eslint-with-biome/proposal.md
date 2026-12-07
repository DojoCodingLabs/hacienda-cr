# Proposal

## Why

El CI de cada PR tarda ~5.3 min (jobs `ci` + `packages`) y el bloque `turbo run lint typecheck build test` domina el job `ci`. El lint actual (ESLint + Prettier) requiere múltiples procesos y plugins, y el issue #147 propone evaluar **Biome** — un solo binario Rust con lint + format — como reemplazo. Este change adopta Biome como herramienta única de lint/format del repositorio, documentando y resolviendo los problemas que la migración introduce.

## What Changes

- Añadir `@biomejs/biome` como devDependency y `biome.json` con reglas equivalentes a la config actual de ESLint (`eslint.config.mjs`: `eslint.configs.recommended` + `typescript-eslint` strict/stylistic + `consistent-type-imports` + `no-unused-vars`) y al formato de Prettier (`.prettierrc`: semi, singleQuote false, trailingComma all, printWidth 100, endOfLine lf).
- Reemplazar el lint de cada paquete (`shared`, `sdk`, `cli`, `mcp`, `mock`) de `eslint src/` → `biome check src/` y el lint del root (`pnpm lint` → `turbo run lint` con Biome).
- Reemplazar `prettier --check`/`--write` por `biome format`/`biome format --write` en `pnpm format`, `pnpm format:fix` y `lint-staged` (pre-commit, solo formato).
- Eliminar `eslint`, `@eslint/js`, `typescript-eslint`, `prettier` del `package.json`, junto con `eslint.config.mjs`, `.prettierrc`, `.prettierignore`.
- Reescribir `scripts/codes-generate/generate.mjs` y `scripts/codes-extract/codes-extract.test.mjs` para usar Biome CLI (`biome format --stdin-file-path`) en lugar de la API programática de Prettier, conservando el contrato R6 de `codes-generation` y el test de freshness byte a byte.
- Actualizar `CONTRIBUTING.md` y `AGENTS.md` con las nuevas convenciones de lint/format (requisito del issue #147).

## Capabilities

### New Capabilities

<!-- Ninguna: cambio de tooling; no introduce comportamiento nuevo del sistema. -->

### Modified Capabilities

- `codes-extraction`: el requisito de verificación de `codes.json` nombra hoy el formateador del repositorio (`.prettierrc`); tras la migración pasa a nombrar el formateador del repo (Biome). Se requiere un delta MODIFIED.

## Impact

- **CI**: `pnpm verify` (scripts/verify.mjs) ejecuta `format` + `turbo run lint`; ambos pasan a Biome. Reducción esperada del tiempo de lint/format y del número de procesos (binario único).
- **Dependencias**: se eliminan `eslint`, `@eslint/js`, `typescript-eslint`, `prettier`; se añade `@biomejs/biome` (versión exacta fijada).
- **Scripts de generación**: `codes-generate` y `codes-extract.test` se reescriben de la API programática de Prettier a Biome CLI; su comportamiento (formateo determinista, test de freshness byte a byte) debe conservarse.
- **Turbo**: la tarea `lint` pasa de `eslint src/` a `biome check` en los cinco paquetes (`shared`, `sdk`, `cli`, `mcp`, `mock`); `dependsOn: ["^build"]` se conserva.
- **Gates existentes**: `spec:verify`, `spec:generate` y `git diff` de `shared/src/generated` deben seguir pasando; el formato de los archivos generados y de `manifest.json` debe mantenerse estable.
- **Riesgos**: diferencias de reformateo (diff masivo inicial), reglas sin equivalente 1:1 en Biome, y la API programática de Prettier en scripts. Mitigaciones detalladas en `design.md`.
