/**
 * Invocación portable de la CLI de Biome.
 *
 * En lugar de depender de `node_modules/.bin/biome` (que en Windows es un shim
 * de shell y requiere `shell: true` para ejecutarse), se invoca el entry JS del
 * paquete con `process.execPath`: Biome resuelve internamente el binario nativo
 * de la plataforma, manteniendo `shell: false` y evitando inyección de
 * argumentos.
 *
 * Nota ESM: este módulo es `.mjs`, así que `require` no está definido; se usa
 * `createRequire(import.meta.url)` para resolver la ruta del entry del paquete.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** @type {string} */
const BIOME_BIN = require.resolve("@biomejs/biome/bin/biome");

/**
 * Ejecuta Biome CLI con argumentos dados.
 *
 * @param {string[]} args Argumentos pasados a Biome.
 * @param {import("node:child_process").SpawnSyncOptions} [options] Opciones de
 *   `spawnSync` (p.ej. `input`, `encoding`).
 * @returns {import("node:child_process").SpawnSyncReturns<string>} Resultado del
 *   proceso (`status`, `stdout`, `stderr`).
 */
export function runBiome(args, options = {}) {
  return spawnSync(process.execPath, [BIOME_BIN, ...args], options);
}
