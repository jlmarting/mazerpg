import { colorAgua, rangoCeldasMar } from './mar.helpers';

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
  const TAM = 32;
  const ANCHO = 800;
  const ALTO = 600;
  const filaOffset = 10.5;
  const colOffset = 20.25;
  const r = rangoCeldasMar(filaOffset, colOffset, TAM, ANCHO, ALTO);

  assert(
    (r.cInicio - colOffset) * TAM <= 0 && (r.cFin - colOffset) * TAM >= ANCHO,
    'el rango cubre el ancho completo del canvas',
  );
  assert(
    (r.fInicio - filaOffset) * TAM <= 0 && (r.fFin - filaOffset) * TAM >= ALTO,
    'el rango cubre el alto completo del área de juego',
  );
  const borde = rangoCeldasMar(0, 0, TAM, ANCHO, ALTO);
  assert(
    borde.fInicio < 0 && borde.cInicio < 0,
    'en el borde superior-izquierdo el rango incluye celdas virtuales negativas',
  );
  assert(
    r.fInicio <= Math.floor(filaOffset) && r.fFin >= Math.ceil(filaOffset + ALTO / TAM),
    'el rango incluye la primera y la última celda visible',
  );

  assert(colorAgua(2, 3) === colorAgua(2, 3), 'el azul del mar es determinista');
  assert(colorAgua(2, 3) !== colorAgua(5, 9), 'el azul varía por celda');
  assert(/^rgb\(\d+, \d+, \d+\)$/.test(colorAgua(-4, -7)), 'el mar funciona con coordenadas negativas');

  console.log(`mar: ${ok}/${total} ok`);
}

main();
