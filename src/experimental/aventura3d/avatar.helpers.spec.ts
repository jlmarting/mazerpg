import { BufferGeometry } from 'three';
import { MODELOS, liberarProto } from '../../render/personajes3d';
import type { Proto } from '../../render/runtime/personajes-runtime';
import {
  CLASES_JUGABLES,
  RANURAS_EDITOR,
  aparienciaDe,
  avatarPorDefecto,
  equipoPorClase,
  itemsPorRanura,
  itemsVisibles,
  sanearAvatar,
} from './avatar';
import { PALETAS } from '../../config/apariencia';
import { ITEMS } from '../../render/personajes3d';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) throw new Error(`FALLO: ${mensaje}`);
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function main(): void {
  const defecto = avatarPorDefecto();
  assert(defecto.clase === 'explorador', 'el avatar por defecto es explorador');
  assert(defecto.equipo.pies !== undefined, 'el avatar por defecto lleva botas');
  assert(['piel', 'pelo', 'torso', 'piernas'].every((z) => typeof defecto.zonas[z as keyof typeof defecto.zonas] === 'string'), 'el avatar por defecto tiene las cuatro zonas de tinte');

  assert(CLASES_JUGABLES.every((clase) => clase in MODELOS), 'todas las clases jugables existen en el contrato');
  assert(!('goblin' in Object.fromEntries(CLASES_JUGABLES.map((c) => [c, true]))), 'las especies no entran en las clases jugables');

  const nulo = sanearAvatar(null);
  assert(nulo.clase === defecto.clase, 'sanear(null) devuelve el avatar por defecto');

  const claseMala = sanearAvatar({ clase: 'inventada' });
  assert(claseMala.clase === 'explorador', 'una clase inexistente cae a explorador');

  const ranuraMala = sanearAvatar({ equipo: { cabeza: 'botas_cuero' } });
  assert(ranuraMala.equipo.cabeza === undefined, 'un item de otra ranura se descarta');

  const itemBueno = sanearAvatar({ equipo: { cabeza: 'casco_acero' } });
  assert(itemBueno.equipo.cabeza === 'casco_acero', 'un item de la ranura correcta se conserva');

  const zonasMalas = sanearAvatar({ zonas: { piel: '#000000' } });
  const pieles = PALETAS.piel;
  assert(pieles.includes(zonasMalas.zonas.piel), 'un tinte fuera de paleta se sustituye por uno válido');

  const apariencia = aparienciaDe({ ...defecto, clase: 'guerrero_f' });
  assert(apariencia.formato === 2, 'la apariencia es de formato 2');
  assert(apariencia.genero === 'f', 'la clase _f produce género femenino');
  assert(apariencia.equipo3d !== undefined, 'la apariencia lleva el equipo 3D');

  const items = itemsVisibles(defecto);
  assert(items.every((id) => id in ITEMS), 'los items visibles existen en el catálogo');
  assert(items.length > 0, 'el avatar por defecto lleva algún item');

  const deClase = equipoPorClase('mago_f');
  assert(Object.keys(deClase).length > 0, 'el equipo de clase cae al de su variante masculina');

  assert(RANURAS_EDITOR.every((r) => itemsPorRanura(r).length >= 0), 'las ranuras del editor se pueden listar');
  for (const ranura of RANURAS_EDITOR) {
    const ids = itemsPorRanura(ranura);
    assert(ids.every((id) => ITEMS[id].ranura === ranura), `los items de ${ranura} respetan su ranura`);
  }

  const geometria = new BufferGeometry();
  let dispuestas = 0;
  geometria.addEventListener('dispose', () => { dispuestas++; });
  liberarProto({ altoMm: 1, hombroMm: 1, caderaMm: 1, grupos: { torso: geometria }, zonas: {} } as Proto);
  assert(dispuestas === 1, 'liberarProto dispone las geometrías del proto');

  console.log(`${ok}/${total} ok`);
}

main();
