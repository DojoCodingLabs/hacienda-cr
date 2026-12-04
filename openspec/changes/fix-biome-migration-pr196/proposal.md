# Proposal

## Why

El PR #196 (`ci: replace ESLint + Prettier with Biome`) está **bloqueado** por un review con cambios solicitados (`CHANGES_REQUESTED`). El commit `1aa5737` mezcló la migración a Biome con contenido de un `main` viejo (9-nov) que revierte cambios ya mergeados, y la configuración de Biome tiene huecos de paridad frente a la config de ESLint que reemplaza. Los checks de CI pasan porque los reverts están en docs/config/overrides dev-only y el lint resultante es más laxo que el de ESLint, así que el verde de CI no refleja el problema.

## What Changes

- **Restaurar los 5 archivos contaminados desde `main`**, conservando solo las líneas intencionales de Biome:
  - `.github/workflows/ci.yml`: quitar `pull_request.branches: [ main ]` (revierte #155; rompe CI en PRs apilados).
  - `pnpm-workspace.yaml`: restaurar `"typed-rest-client>qs": "6.16.1"` (revierte #153, advisory transitivo dev-only) y **eliminar `minimumReleaseAgeExclude`** de `@biomejs/*` (2.6.10 ya supera las 24 h del gate).
  - `AGENTS.md` y `CONTRIBUTING.md`: restaurar Node `22.22.1+`, links a Support matrix/Roadmap/0.14.0 y el estado real de Forge; conservar solo el párrafo de Biome añadido.
  - `docs/forge-reachability-audit.md`: restaurar las actualizaciones 2026-10-23 y 2026-11-26 y el estado de log (solo deben cambiar la línea de comando `eslint` → `biome lint` y la frase que la acompaña: `scoped ESLint pass` → `scoped Biome lint pass`).
- **Cerrar los huecos de paridad de lint** frente a `eslint.config.mjs` (recommended + typescript-eslint strict/stylistic):
  - Activar `style/useImportType` (equivalente a `@typescript-eslint/consistent-type-imports`).
  - Activar `correctness/noUnusedImports` (ESLint lo cubría vía `no-unused-vars`; Biome lo separa de `noUnusedVariables`).
  - Activar `suspicious/noUnusedExpressions` (estaba en `"off"` explícito aunque el árbol no produce diagnósticos).
  - Activar `nursery/noDynamicDelete` (equivalente a `@typescript-eslint/no-dynamic-delete`; 3 ocurrencias) con supresiones `biome-ignore` donde aplique o refactor mínimo.
- **Portabilidad Windows** de la invocación del binario Biome en `scripts/codes-generate/generate.mjs` y `scripts/codes-extract/codes-extract.test.mjs` (`node_modules/.bin/biome` sin extensión falla en Windows).
- **Mantener fuera del PR** el commit local `872f89b` (archivo de changes OpenSpec ajenos: `modularize-pr-132`, `sync-stack-and-modularize-pr123`); no se pushea en este PR.

Este change **no cambia comportamiento de runtime** del sistema: es tooling de lint/format, CI y documentación. Por eso `skip_specs: true` (sin delta de spec).

## Capabilities

### New Capabilities

Ninguna: no se introduce comportamiento de sistema observable.

### Modified Capabilities

Ninguna: `codes-extraction` ya fue actualizado por el change original (`replace-eslint-with-biome`) para nombrar Biome; este change no altera ese requisito.

## Impact

- **Código afectado**: `packages/sdk/src/config/config-manager.ts`, `packages/sdk/src/__fixtures__/document-generator.ts` (delete dinámico), `packages/sdk/src/signing/document-verifier.ts` (import type), `scripts/codes-generate/generate.mjs`, `scripts/codes-extract/codes-extract.test.mjs` (invocación del binario).
- **Config**: `biome.json`, `pnpm-workspace.yaml`, `package.json`.
- **CI/docs**: `.github/workflows/ci.yml`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/forge-reachability-audit.md`.
- **Dependencias**: restaure `typed-rest-client>qs@6.16.1` (dev-only); se elimina `minimumReleaseAgeExclude` de `@biomejs/*`.
- **Sin cambios** de API pública, contrato de datos ni comportamiento de firmado/emisión.
