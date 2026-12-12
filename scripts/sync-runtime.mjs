/**
 * Copia el build del runtime de personajes del taller al juego.
 *
 *   node scripts/sync-runtime.mjs --from ~/mazerpg-lab/runtime/dist
 *   node scripts/sync-runtime.mjs --check
 *
 * El taller es la fuente; el juego guarda una copia vendorizada en
 * `src/render/runtime/` para que Vite y `tsc` no dependan del repo del taller.
 * El script vive en el consumidor: el taller nunca lee ni importa este repo.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DESTINO = join(RAIZ, 'src', 'render', 'runtime');
const ARCHIVOS = ['personajes-runtime.js', 'personajes-runtime.d.ts'];

function arg(nombre, porDefecto = null) {
  const i = process.argv.indexOf(nombre);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : porDefecto;
}

const origen = resolve(
  arg('--from', process.env.MAZERPG_RUNTIME ?? join(homedir(), 'mazerpg-lab', 'runtime', 'dist')),
);
const check = process.argv.includes('--check');

for (const archivo of ARCHIVOS) {
  if (!existsSync(join(origen, archivo))) {
    console.error(`[runtime] falta ${join(origen, archivo)}. Compila el taller: npx tsc -p runtime/tsconfig.json`);
    process.exit(2);
  }
}
const js = readFileSync(join(origen, 'personajes-runtime.js'), 'utf8');
if (!/export class Rig/.test(js) || !/from 'three'/.test(js)) {
  console.error('[runtime] el build no parece el núcleo de personajes');
  process.exit(2);
}

function sha(ruta) {
  return createHash('sha256').update(readFileSync(ruta)).digest('hex');
}

if (check) {
  let fallos = 0;
  for (const archivo of ARCHIVOS) {
    const local = join(DESTINO, archivo);
    if (!existsSync(local)) { console.error(`[runtime] FALTA ${archivo}`); fallos++; continue; }
    if (sha(local) !== sha(join(origen, archivo))) { console.error(`[runtime] DERIVA ${archivo}`); fallos++; }
  }
  if (fallos > 0) {
    console.error(`[runtime] ${fallos} archivo(s) con deriva; ejecuta sin --check para sincronizar`);
    process.exit(1);
  }
  console.log('[runtime] copia vendorizada al día');
  process.exit(0);
}

mkdirSync(DESTINO, { recursive: true });
const sumas = [];
for (const archivo of ARCHIVOS) {
  copyFileSync(join(origen, archivo), join(DESTINO, archivo));
  sumas.push(`${sha(join(DESTINO, archivo))}  ${archivo}`);
}
writeFileSync(join(DESTINO, 'SHA256SUMS'), sumas.join('\n') + '\n', 'utf8');
console.log(`[runtime] ${ARCHIVOS.length} archivos copiados de ${origen} a src/render/runtime/`);
