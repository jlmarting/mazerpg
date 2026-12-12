/**
 * Contrato del consumidor: el perfil y el runtime deben coincidir con el
 * `personajes.contract.json` generado por el taller. Este test es el gate de
 * F1b: si el goblin vuelve a la Z global o un item desaparece, falla.
 */
import CONTRATO_JSON from './personajes.contract.json';
import PERFIL_JSON from './personajes.perfil.json';
import { ALTO_POR_CLASE, ITEMS, MODELOS, Z, pivoteDe } from './personajes3d';
import { EQUIPO_EXPLORADOR, EQUIPO_INICIAL, EQUIPO_MAGO } from '../config/apariencia';
import type { RanuraEquipo } from '../core/avatarTintes';

interface ContratoBase {
  glb: string;
  shoulder_x: number;
  hip_x: number;
  joints: Record<string, number>;
}
interface Contrato {
  _generated?: string;
  schema: number;
  format: string;
  units: string;
  bases: Record<string, ContratoBase>;
  items: Record<string, { slot: string; material: string; glb: { m: string; f: string } }>;
}
interface Perfil {
  classes: Record<string, {
    base: string;
    heightCells: number;
    url?: string;
    equipment?: Record<string, string>;
  }>;
  slots: Record<string, string>;
}

const CONTRATO = CONTRATO_JSON as unknown as Contrato;
const PERFIL = PERFIL_JSON as unknown as Perfil;

let ok = 0;
let total = 0;
function assert(cond: boolean, msg: string): void {
  total++;
  if (!cond) throw new Error(`FALLO: ${msg}`);
  ok++;
  console.log(`ok ${total} - ${msg}`);
}

const JOINTS: Array<[string, keyof typeof Z]> = [
  ['ankle', 'tobillo'], ['knee', 'rodilla'], ['hip', 'cadera'], ['spine', 'espina'],
  ['waist', 'cintura'], ['elbow', 'codo'], ['shoulder', 'hombro'], ['wrist', 'muneca'],
  ['neck', 'cuello'],
];
const SLOT_ES: Record<string, RanuraEquipo> = Object.fromEntries(
  Object.entries(PERFIL.slots).map(([es, en]) => [en, es as RanuraEquipo]),
);
const MATERIAL_ES: Record<string, string> = {
  steel: 'acero', iron: 'hierro', gold: 'oro', leather: 'cuero', cloth: 'tela', wood: 'madera',
};

// --- contrato --------------------------------------------------------------
assert(CONTRATO.schema === 1, 'el contrato declara schema 1');
assert(CONTRATO.format === 'glTF-2.0', 'el contrato declara glTF 2.0');
assert(CONTRATO.units === 'forja', 'el contrato declara unidades de forja');
assert(typeof CONTRATO._generated === 'string' && CONTRATO._generated.includes('mazerpg-lab'),
  'el fixture está marcado como generado por el taller');
assert(!('guerrero' in CONTRATO.bases) && !('explorador' in CONTRATO.bases),
  'el contrato no contiene clases del consumidor');

// --- perfil ↔ modelo -------------------------------------------------------
for (const [clase, ficha] of Object.entries(PERFIL.classes)) {
  assert(MODELOS[clase] !== undefined, `${clase}: el runtime tiene modelo`);
  assert(ALTO_POR_CLASE[clase] === ficha.heightCells, `${clase}: altura del perfil`);
  const base = CONTRATO.bases[ficha.base];
  assert(base !== undefined, `${clase}: la base ${ficha.base} existe en el contrato`);
  if (!base) continue;
  const modelo = MODELOS[clase];
  assert(modelo.hombroX === base.shoulder_x, `${clase}: hombro_x del contrato`);
  assert(modelo.caderaX === base.hip_x, `${clase}: cadera_x del contrato`);
  for (const [en, es] of JOINTS) {
    if (base.joints[en] === undefined) continue;
    assert(modelo.joints[es] === base.joints[en], `${clase}: ${en} (${es}) coincide con el contrato`);
  }
  if (ficha.url) assert(modelo.url === ficha.url, `${clase}: URL del perfil`);
  else assert(modelo.url === base.glb, `${clase}: URL del contrato`);
}

// --- goblin: la Z por base, no la global -----------------------------------
const goblin = MODELOS.goblin;
assert(goblin.joints.espina === 12.5, 'goblin: espina 12,5 del contrato');
assert(goblin.joints.muneca === 9.3, 'goblin: muneca 9,3 del contrato');
assert(goblin.hombroX === 2.736, 'goblin: hombro_x 2,736 del contrato');
assert(goblin.caderaX === 1.56, 'goblin: cadera_x 1,56 del contrato');
const proto = { hombroMm: 4.128, caderaMm: 1.872 };
assert(pivoteDe('torso', proto, goblin.joints)[1] === 12.5,
  'el torso del goblin pivota en SU espina (12,5), no en la global');
assert(pivoteDe('torso', proto)[1] === Z.espina,
  'sin tabla de base, el pivote sigue siendo la Z global (compatibilidad)');
assert(pivoteDe('torso', proto, goblin.joints)[1] !== pivoteDe('torso', proto)[1],
  'la Z por base cambia el pivote del goblin');

// --- items ----------------------------------------------------------------
const ids = Object.keys(ITEMS);
assert(ids.length === 24, `catálogo con 24 items (${ids.length})`);
for (const [id, item] of Object.entries(CONTRATO.items)) {
  const runtime = ITEMS[id];
  assert(runtime !== undefined, `${id}: existe en el runtime`);
  if (!runtime) continue;
  assert(SLOT_ES[item.slot] === runtime.ranura, `${id}: slot ${item.slot} → ${runtime.ranura}`);
  assert(MATERIAL_ES[item.material] === runtime.material, `${id}: material ${item.material}`);
  assert(item.glb.m.endsWith(`${id}.glb`) && item.glb.f.endsWith(`${id}.glb`),
    `${id}: GLB declarado por género`);
}

// --- equipos por clase: el perfil no inventa items -------------------------
const EQUIPOS: Array<[string, Record<string, string | undefined>]> = [
  ['guerrero', EQUIPO_INICIAL as Record<string, string | undefined>],
  ['explorador', EQUIPO_EXPLORADOR as Record<string, string | undefined>],
  ['mago', EQUIPO_MAGO as Record<string, string | undefined>],
];
for (const [clase, equipo] of EQUIPOS) {
  const perfil = PERFIL.classes[clase]?.equipment ?? {};
  for (const [slotEn, id] of Object.entries(perfil)) {
    const slotEs = SLOT_ES[slotEn];
    assert(!!slotEs, `${clase}: slot ${slotEn} declarado en el perfil`);
    if (!slotEs) continue;
    assert(equipo[slotEs] === id, `${clase}: ${slotEn} coincide con el equipo del juego`);
    assert(id in ITEMS, `${clase}: ${id} existe en el catálogo`);
  }
}

console.log(`\npersonajes3d.contrato: ${ok}/${total} comprobaciones`);
