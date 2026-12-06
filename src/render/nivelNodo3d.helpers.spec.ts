import { estimarMemoriaTextura, estiloDeMuros, planDeNodo } from './nivelNodo3d';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) {
    throw new Error(`FALLO: ${mensaje}`);
  }
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function main(): void {
  const activo = planDeNodo('activo', 'dungeon');
  assert(activo.suelo === 'malla', 'activo: suelo con geometría por celda');
  assert(activo.muros, 'activo: muros');
  assert(activo.arquitectura, 'activo: arquitectura');
  assert(activo.props, 'activo: props');
  assert(activo.niebla === 'viva', 'activo: niebla viva');

  const hot = planDeNodo('hot', 'dungeon');
  assert(hot.suelo === 'malla', 'hot: suelo con geometría por celda');
  assert(hot.muros, 'hot: muros');
  assert(hot.arquitectura, 'hot: arquitectura');
  assert(hot.props, 'hot: props');
  assert(hot.niebla === 'bake', 'hot: niebla horneada (una pasada)');

  const lod = planDeNodo('lod', 'dungeon');
  assert(lod.suelo === 'plano', 'lod: plano con textura');
  assert(!lod.muros, 'lod: sin muros');
  assert(!lod.arquitectura, 'lod: sin arquitectura');
  assert(!lod.props, 'lod: sin props');
  assert(lod.niebla === 'ninguna', 'lod: sin niebla');

  const cold = planDeNodo('cold', 'dungeon');
  assert(cold.suelo === 'ninguno', 'cold: sin geometría');
  assert(!cold.muros && !cold.arquitectura && !cold.props, 'cold: sin nada que construir');
  assert(cold.niebla === 'ninguna', 'cold: sin niebla');

  assert(planDeNodo('activo', 'casa').muros, 'casa: tiene muros');
  assert(!planDeNodo('activo', 'campo').muros, 'campo: sin muros de piedra');
  assert(!planDeNodo('activo', 'exterior').muros, 'exterior: sin muros de piedra');
  assert(planDeNodo('activo', 'campo').niebla === 'viva', 'campo: sigue teniendo niebla');

  assert(estimarMemoriaTextura(640, 640) === 1638400, 'textura 640² RGBA = 1,6 MB');
  assert(estimarMemoriaTextura(256, 256, 1) === 65536, 'textura 256² de 1 byte');
  assert(estimarMemoriaTextura(0, 10) === 0, 'textura vacía no reserva');

  assert(estiloDeMuros('dungeon') === 'ladrillo', 'mazmorra: muros de ladrillo');
  assert(estiloDeMuros('casa') === 'yeso', 'casa: muros de yeso');
  assert(estiloDeMuros('campo') === 'ninguno', 'campo: sin muros');
  assert(estiloDeMuros('exterior') === 'ninguno', 'exterior: sin muros');
  assert(planDeNodo('activo', 'casa').muros === (estiloDeMuros('casa') !== 'ninguno'), 'casa: muros coherentes con el estilo');

  console.log(`${ok}/${total} ok`);
}

main();
