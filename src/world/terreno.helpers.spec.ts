import { Celda, esTerreno } from './Celda';
import { serializarMapa, deserializarMapa } from './serialization';
import { aplicarDelta } from './mundo';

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

function mapaBasico(filas: number, columnas: number): Celda[][] {
  const mapa: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    const fila: Celda[] = [];
    for (let c = 0; c < columnas; c++) fila.push(new Celda(f, c));
    mapa.push(fila);
  }
  return mapa;
}

function main(): void {
  assert(new Celda(0, 0).tipoTerreno === 'ninguno', 'por defecto no hay terreno declarado');

  const mapa = mapaBasico(8, 8);
  mapa[3][4].tipoTerreno = 'agua';
  mapa[3][4].esTransitable = false;
  mapa[5][6].tipoTerreno = 'camino';
  mapa[5][6].esTransitable = true;
  mapa[0][7].tipoTerreno = 'cesped';

  const datos = serializarMapa(mapa, { v2: true });
  assert(datos.includes('|T'), 'la cola v2 incluye la sección T');

  const otro = mapaBasico(8, 8);
  deserializarMapa(otro, datos);
  assert(otro[3][4].tipoTerreno === 'agua', 'agua sobrevive a la serialización');
  assert(otro[5][6].tipoTerreno === 'camino', 'camino sobrevive a la serialización');
  assert(otro[0][7].tipoTerreno === 'cesped', 'césped sobrevive a la serialización');
  assert(otro[2][2].tipoTerreno === 'ninguno', 'celdas sin terreno quedan en ninguno');

  const limpio = mapaBasico(3, 3);
  const sinTerreno = serializarMapa(limpio, { v2: true });
  assert(!sinTerreno.includes('|T'), 'sin terrenos no se emite la sección T');

  const antiguo = mapaBasico(3, 3);
  deserializarMapa(antiguo, serializarMapa(limpio));
  assert(antiguo[1][1].tipoTerreno === 'ninguno', 'payload v1 sin cola ⇒ sin terreno');

  const desconocido = mapaBasico(8, 8);
  deserializarMapa(desconocido, datos.replace('|T', '|T0,0,lava;'));
  assert(desconocido[0][0].tipoTerreno === 'ninguno', 'terreno desconocido se descarta');
  assert(desconocido[3][4].tipoTerreno === 'agua', 'un registro inválido no rompe el resto');

  aplicarDelta(mapa, {
    fmt: 1,
    nodoId: 'parcela-P1',
    fila: 2,
    columna: 2,
    autoria: 'P1',
    tick: 1,
    cambio: { tipo: 'decor', campo: 'tipoTerreno', valor: 'tierra' },
  });
  assert(mapa[2][2].tipoTerreno === 'tierra', 'el delta decor.tipoTerreno aplica el terreno');

  aplicarDelta(mapa, {
    fmt: 1,
    nodoId: 'parcela-P1',
    fila: 2,
    columna: 2,
    autoria: 'P1',
    tick: 2,
    cambio: { tipo: 'decor', campo: 'tipoTerreno', valor: 'lava' },
  });
  assert(mapa[2][2].tipoTerreno === 'tierra', 'delta con terreno inválido se rechaza');

  aplicarDelta(mapa, {
    fmt: 1,
    nodoId: 'parcela-P1',
    fila: 2,
    columna: 2,
    autoria: 'P1',
    tick: 3,
    cambio: { tipo: 'decor', campo: 'tipoTerreno', valor: null },
  });
  assert(mapa[2][2].tipoTerreno === 'ninguno', 'delta con null vuelve a ninguno');

  const muebles = mapaBasico(2, 2);
  aplicarDelta(muebles, {
    fmt: 1,
    nodoId: 'casa',
    fila: 1,
    columna: 1,
    autoria: 'P1',
    tick: 4,
    cambio: { tipo: 'decor', campo: 'mueble', valor: 'cama' },
  });
  assert(muebles[1][1].mueble === 'cama', 'el delta decor.mueble sigue intacto');

  // Parcela v2: playa y fachada de la casa espejo.
  assert(esTerreno('arena'), 'arena es un terreno válido');
  assert(esTerreno('roca'), 'roca es un terreno válido');
  assert(new Celda(0, 0).fachada === 'ninguna', 'por defecto no hay fachada');

  const conArena = mapaBasico(4, 4);
  conArena[1][1].tipoTerreno = 'arena';
  conArena[1][1].esTransitable = true;
  const datosArena = serializarMapa(conArena, { v2: true });
  const conArena2 = mapaBasico(4, 4);
  deserializarMapa(conArena2, datosArena);
  assert(conArena2[1][1].tipoTerreno === 'arena', 'arena sobrevive a la serialización');

  aplicarDelta(mapa, {
    fmt: 1,
    nodoId: 'parcela-P1',
    fila: 1,
    columna: 1,
    autoria: 'P1',
    tick: 5,
    cambio: { tipo: 'decor', campo: 'tipoTerreno', valor: 'arena' },
  });
  assert(mapa[1][1].tipoTerreno === 'arena', 'el delta decor.tipoTerreno acepta arena');

  const huella = mapaBasico(2, 2);
  huella[0][1].fachada = 'puerta';
  assert(huella[0][1].fachada === 'puerta', 'la fachada se asigna por celda');

  console.log(`terreno: ${ok}/${total} ok`);
}

main();
