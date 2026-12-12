/**
 * Verifica que la copia vendorizada del runtime produce el golden de matrices
 * (`runtime/test/runtime.test.mjs` del taller). No sustituye a `npm test`:
 * es una comprobación de paridad medida sobre el artefacto que consume Vite.
 *
 *   node scripts/verify-runtime.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import {
  Rig, Z,
} from '../src/render/runtime/personajes-runtime.js';

const GOLDEN = 'e0cc16d8c5d554f5d64e84a6ea9a24e691a3bf4331aa0aad138373092eec1a80';
const GRUPOS = [
  'pelvis', 'torso', 'cuello', 'casco', 'petoT', 'escL', 'armaR', 'vaina', 'espalda',
  'cadL', 'cadR', 'rodL', 'rodR', 'tobL', 'tobR', 'homL', 'homR', 'codL', 'codR',
  'munL', 'munR', 'pelo', 'homT', 'homAL', 'homAR', 'guantL', 'guantR',
  'bracL', 'bracR', 'faldL', 'faldR', 'grebL', 'grebR', 'botL', 'botR', 'mochila',
];

function caja() {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.deleteAttribute('uv');
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(0.5), 3));
  return geo;
}

function proto() {
  const grupos = {};
  for (const grupo of GRUPOS) grupos[grupo] = caja();
  return { altoMm: 22, hombroMm: 4.128, caderaMm: 1.872, grupos, zonas: {} };
}

const rig = new Rig(proto(), 1, Z);
rig.setEstado('walking');
rig.orientar(0, 0);
for (let i = 0; i < 180; i++) {
  rig.orientar(i * 0.01, 0);
  rig.update(1 / 60);
}
rig.setEstado('attacking');
for (let i = 0; i < 40; i++) rig.update(1 / 60);
rig.setEstado('defending');
for (let i = 0; i < 40; i++) rig.update(1 / 60);
rig.setEstado('fallen');
for (let i = 0; i < 40; i++) rig.update(1 / 60);
rig.raiz.updateMatrixWorld(true);

const partes = [];
for (const grupo of GRUPOS) {
  const nodo = rig.joint(grupo);
  if (!nodo) continue;
  nodo.updateWorldMatrix(true, false);
  partes.push(grupo, ...nodo.matrixWorld.elements.map((v) => v.toFixed(6)));
}
const huella = createHash('sha256').update(partes.join('|')).digest('hex');
assert.equal(huella, GOLDEN);
console.log(`[runtime] matrices del vendor coinciden con el golden (${huella.slice(0, 12)}…)`);
