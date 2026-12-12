/**
 * Sincroniza el bundle del taller al juego (consumidor).
 *
 *   node scripts/sync-personajes.mjs --from ~/mazerpg-lab/dist/personajes/0.1.0
 *   node scripts/sync-personajes.mjs --from <bundle> --check
 *   node scripts/sync-personajes.mjs --from <bundle> --clean
 *
 * Verifica `SHA256SUMS` antes de copiar. No edita el perfil del consumidor:
 * las URLs canónicas salen del contrato (`personajes.json`).
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MODELOS = join(RAIZ, 'public', 'modelos');
const CONTRATO = join(RAIZ, 'src', 'render', 'personajes.contract.json');

function arg(nombre, porDefecto = null) {
  const i = process.argv.indexOf(nombre);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : porDefecto;
}
const bundle = resolve(arg('--from', process.env.MAZERPG_BUNDLE ?? ''));
const check = process.argv.includes('--check');
const clean = process.argv.includes('--clean');

if (!bundle || !existsSync(join(bundle, 'SHA256SUMS'))) {
  console.error('uso: node scripts/sync-personajes.mjs --from <bundle> [--check] [--clean]');
  process.exit(2);
}

function sha(ruta) {
  return createHash('sha256').update(readFileSync(ruta)).digest('hex');
}

const lineas = readFileSync(join(bundle, 'SHA256SUMS'), 'utf8').split('\n').filter(Boolean);
const entradas = lineas.map((linea) => {
  const m = linea.match(/^([0-9a-f]{64})  (.+)$/);
  if (!m) throw new Error(`línea inválida en SHA256SUMS: ${linea}`);
  const destino = resolve(bundle, m[2]);
  if (!destino.startsWith(bundle + sep)) throw new Error(`ruta fuera del bundle: ${m[2]}`);
  return { hash: m[1], rel: m[2], ruta: destino };
});

let fallos = 0;
for (const e of entradas) {
  if (!existsSync(e.ruta)) { console.error(`FALTA ${e.rel}`); fallos++; continue; }
  if (sha(e.ruta) !== e.hash) { console.error(`DERIVA ${e.rel}`); fallos++; }
}
if (fallos > 0) {
  console.error(`[sync] ${fallos} archivo(s) con deriva; no se copia nada`);
  process.exit(1);
}
console.log(`[sync] ${entradas.length} archivos verificados en ${bundle}`);
if (check) process.exit(0);

if (clean && existsSync(MODELOS)) rmSync(MODELOS, { recursive: true, force: true });
mkdirSync(join(MODELOS, 'items', 'm'), { recursive: true });
mkdirSync(join(MODELOS, 'items', 'f'), { recursive: true });

function copiar(rel, destinoRel = rel) {
  const origen = join(bundle, rel);
  const destino = join(MODELOS, destinoRel);
  mkdirSync(join(destino, '..'), { recursive: true });
  copyFileSync(origen, destino);
}

for (const nombre of readdirSync(join(bundle, 'modelos')).filter((n) => n.endsWith('.glb'))) {
  copiar(`modelos/${nombre}`, nombre);
}
for (const g of ['m', 'f']) {
  const dir = join(bundle, 'items', g);
  if (!existsSync(dir)) continue;
  for (const nombre of readdirSync(dir).filter((n) => n.endsWith('.glb') || n === 'items.json')) {
    copiar(`items/${g}/${nombre}`);
  }
}
if (existsSync(join(bundle, 'items', 'items.json'))) copiar('items/items.json');

const contrato = JSON.parse(readFileSync(join(bundle, 'personajes.json'), 'utf8'));
contrato._generated = 'mazerpg-lab/exportar.py; no editar a mano';
writeFileSync(CONTRATO, JSON.stringify(contrato, null, 2) + '\n', 'utf8');

const glbs = entradas.filter((e) => e.rel.endsWith('.glb')).length;
console.log(`[sync] ${glbs} GLB + contrato copiados a public/modelos/ y ${basename(CONTRATO)}`);
