import { dimsTexturaNodo, texelAjustado, texelPorCelda } from './suelo3d';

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
  assert(texelPorCelda('dungeon') === 8, 'mazmorra a 8 px/celda');
  assert(texelPorCelda('casa') === 16, 'casa a 16 px/celda (más detalle)');
  assert(texelPorCelda('campo') === 8, 'campo a 8 px/celda');
  assert(texelPorCelda('exterior') === 8, 'exterior a 8 px/celda');

  const nodo80 = dimsTexturaNodo(80, 80, 8);
  assert(nodo80.ancho === 640 && nodo80.alto === 640, 'nodo 80×80 a 8 px → 640²');

  const casa = dimsTexturaNodo(9, 16, 16);
  assert(casa.ancho === 256 && casa.alto === 144, 'casa 9×16 a 16 px → 256×144');

  const isla = dimsTexturaNodo(50, 50, 8);
  assert(isla.ancho === 400 && isla.alto === 400, 'isla 50×50 a 8 px → 400²');

  assert(texelAjustado(80, 80, 8) === 8, '80×80 a 8 cabe en 2048');
  assert(texelAjustado(80, 80, 32, 2048) === 25, '32 px/celda se recorta a lo que cabe');
  assert(texelAjustado(300, 300, 8, 2048) === 6, 'un nodo enorme reduce el texel para caber');
  assert(texelAjustado(1, 1, 16, 2048) === 16, 'un nodo diminuto conserva el texel');

  const ajustado = texelAjustado(300, 300, 8, 2048);
  const dims = dimsTexturaNodo(300, 300, ajustado);
  assert(dims.ancho <= 2048 && dims.alto <= 2048, 'el resultado ajustado nunca excede el límite');

  console.log(`${ok}/${total} ok`);
}

main();
