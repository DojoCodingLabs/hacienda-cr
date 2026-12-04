#!/usr/bin/env node
/**
 * Guardia anti-regresión para los 5 archivos protegidos del PR #196.
 *
 * Verifica que estos archivos solo difieran de `origin/main` en la allowlist
 * definida en la decisión D1 del design del change `fix-biome-migration-pr196`
 * (restauración desde `main` + única intención Biome). Cualquier hunk ajeno
 * (contaminación de un base viejo, o un cambio no coordinado en esos archivos)
 * hace fallar el check.
 *
 * Uso:
 *   node scripts/check-protected-files.mjs
 *
 * Requiere que exista el ref local `origin/main` (ejecutar `git fetch origin`
 * o `git fetch origin main --depth=1` antes). Compara `origin/main` contra el
 * árbol de trabajo (`git diff origin/main`), así que también detecta cambios
 * sin commitear.
 *
 * Si el diff actual difiere del dorado, se imprime el diff real y sale con
 * código 1. El dorado se actualiza deliberadamente solo cuando se hace un
 * cambio intencional aprobado en esos archivos (ver design D1).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

const PROTECTED_FILES = [
  ".github/workflows/ci.yml",
  "pnpm-workspace.yaml",
  "AGENTS.md",
  "CONTRIBUTING.md",
  "docs/forge-reachability-audit.md",
];

const GOLDEN_PATH = join(root, "scripts/fixtures/protected-diffs/diff.txt");

function hasOriginMain() {
  try {
    execFileSync("git", ["rev-parse", "--verify", "origin/main"], {
      cwd: root,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function currentDiff() {
  return execFileSync("git", ["diff", "origin/main", "--", ...PROTECTED_FILES], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function readGolden() {
  try {
    return readFileSync(GOLDEN_PATH, "utf8");
  } catch {
    console.error(`verify: no se encontró el dorado de la allowlist en ${GOLDEN_PATH}.`);
    process.exit(2);
  }
}

if (!hasOriginMain()) {
  console.error(
    "verify: el check anti-regresión requiere el ref local `origin/main`; " +
      "ejecuta `git fetch origin` (o `git fetch origin main --depth=1`) primero.",
  );
  process.exit(2);
}

const golden = readGolden();
const diff = currentDiff();

if (diff === golden) {
  console.log(
    "verify: OK — los 5 archivos protegidos solo difieren de `origin/main` " +
      "en la allowlist de D1.",
  );
  process.exit(0);
}

console.error(
  "verify: FAIL — los 5 archivos protegidos difieren de `origin/main` fuera " +
    "de la allowlist de D1 (design de fix-biome-migration-pr196).\n" +
    "Esto suele indicar contaminación de un base viejo o un cambio no " +
    "aprobado en esos archivos. Si el cambio fue intencional y revisado, " +
    "actualiza el dorado en scripts/fixtures/protected-diffs/diff.txt.\n",
);
// Imprime el diff real (dorado vs. actual) para triage.
console.error(`=== diff actual vs origin/main (${PROTECTED_FILES.length} archivos) ===`);
console.error(diff === "" ? "(sin diferencias)" : diff);
process.exit(1);
