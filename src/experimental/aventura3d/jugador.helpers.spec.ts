import { Celda } from '../../world/Celda';
import { generarLaberinto, type Laberinto, type ZonaId } from './laberinto';
import {
  ACELERACION,
  RADIO_JUGADOR,
  VEL_ANDAR,
  avanzarJugador,
  crearJugador,
  enRadioDeSalida,
  resolverMovimiento,
  type EntradaJugador,
  type Jugador,
} from './jugador';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) throw new Error(`FALLO: ${mensaje}`);
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function labAbierto(filas: number, columnas: number): Laberinto {
  const celdas: Celda[][] = [];
  const zonas: ZonaId[][] = [];
  for (let f = 0; f < filas; f++) {
    celdas[f] = [];
    zonas[f] = [];
    for (let c = 0; c < columnas; c++) {
      const celda = new Celda(f, c);
      celda.esTransitable = true;
      celdas[f][c] = celda;
      zonas[f][c] = 0;
    }
  }
  return {
    filas,
    columnas,
    semilla: 1,
    celdas,
    entrada: { fila: 1, columna: 0 },
    salida: { fila: filas - 1, columna: columnas - 1 },
    distancia: 0,
    zonas,
  };
}

function solidas(lab: Laberinto, celdas: Array<[number, number]>): void {
  for (const [f, c] of celdas) lab.celdas[f][c].esTransitable = false;
}

const entradaQuieta: EntradaJugador = { adelante: false, atras: false, izquierda: false, derecha: false, correr: false };

function dentroDeSolida(lab: Laberinto, x: number, z: number, radio: number): boolean {
  for (let f = 0; f < lab.filas; f++) {
    for (let c = 0; c < lab.columnas; c++) {
      if (lab.celdas[f][c].esTransitable) continue;
      const cx = Math.min(Math.max(x, c), c + 1);
      const cz = Math.min(Math.max(z, f), f + 1);
      if ((x - cx) ** 2 + (z - cz) ** 2 < radio * radio) return true;
    }
  }
  return false;
}

function main(): void {
  assert(RADIO_JUGADOR === 0.26, 'el radio del jugador es 0,26');
  assert(VEL_ANDAR === 0.55, 'la velocidad de andar es 0,55 celdas/s');
  assert(ACELERACION === 8, 'la aceleración es 8/s');

  // Pared frontal
  {
    const lab = labAbierto(5, 5);
    solidas(lab, [[1, 2]]);
    const fin = resolverMovimiento(lab, { x: 1.5, z: 1.5 }, 1.0, 0, RADIO_JUGADOR);
    assert(fin.x <= 2 - RADIO_JUGADOR + 1e-6, 'la pared frontal detiene al jugador antes del muro');
    assert(Math.abs(fin.z - 1.5) < 1e-9, 'la pared frontal no desplaza en z');
  }

  // Deslizamiento
  {
    const lab = labAbierto(5, 5);
    solidas(lab, [[1, 2], [1, 3]]);
    const fin = resolverMovimiento(lab, { x: 1.5, z: 1.5 }, 0.5, 0.5, RADIO_JUGADOR);
    assert(fin.x <= 2 - RADIO_JUGADOR + 1e-6, 'el deslizamiento respeta la pared');
    assert(fin.z > 1.6, 'el deslizamiento conserva la componente paralela');
  }

  // Esquina
  {
    const lab = labAbierto(5, 5);
    solidas(lab, [[1, 2], [2, 1]]);
    const fin = resolverMovimiento(lab, { x: 1.5, z: 1.5 }, 1.0, 1.0, RADIO_JUGADOR);
    assert(!dentroDeSolida(lab, fin.x, fin.z, RADIO_JUGADOR), 'la esquina no permite penetrar el muro');
  }

  // Sin túnel
  {
    const lab = labAbierto(5, 5);
    solidas(lab, [[1, 2]]);
    const fin = resolverMovimiento(lab, { x: 1.5, z: 1.5 }, 5.0, 0, RADIO_JUGADOR);
    assert(fin.x < 2, 'un desplazamiento grande no atraviesa un muro de una celda');
    assert(!dentroDeSolida(lab, fin.x, fin.z, RADIO_JUGADOR), 'el jugador acaba fuera del muro tras un paso grande');
  }

  // Aceleración y velocidad
  {
    const lab = labAbierto(9, 20);
    const jugador: Jugador = crearJugador(lab);
    const avance: EntradaJugador = { ...entradaQuieta, adelante: true };
    const x0 = jugador.x;
    for (let i = 0; i < 60; i++) avanzarJugador(lab, jugador, avance, Math.PI / 2, 1 / 60);
    const recorrido = Math.abs(jugador.x - x0);
    assert(recorrido <= VEL_ANDAR + 1e-6, 'en un segundo no se supera la velocidad de andar');
    assert(recorrido > 0.5 * VEL_ANDAR, 'la aceleración no deja al jugador clavado');
  }

  // Correr
  {
    const lab = labAbierto(9, 30);
    const jugador: Jugador = crearJugador(lab);
    const avance: EntradaJugador = { ...entradaQuieta, adelante: true };
    const x0 = jugador.x;
    for (let i = 0; i < 60; i++) avanzarJugador(lab, jugador, { ...avance, correr: true }, Math.PI / 2, 1 / 60);
    assert(Math.abs(jugador.x - x0) > VEL_ANDAR, 'correr recorre más que andar');
  }

  // Sin input no se mueve
  {
    const lab = labAbierto(9, 9);
    const jugador: Jugador = crearJugador(lab);
    const x0 = jugador.x;
    for (let i = 0; i < 60; i++) avanzarJugador(lab, jugador, entradaQuieta, 0, 1 / 60);
    assert(Math.abs(jugador.x - x0) < 1e-9, 'sin input el jugador se queda quieto');
  }

  // Rumbo inicial
  {
    const generado = generarLaberinto({ semilla: 1234 });
    const jugador = crearJugador(generado);
    const f = generado.entrada.fila;
    const c = generado.entrada.columna + 1;
    const nx = Math.round(Math.sin(jugador.rumbo));
    const nz = Math.round(Math.cos(jugador.rumbo));
    assert(generado.celdas[f + nz][c + nx].esTransitable, 'el rumbo inicial apunta a una salida real');
  }

  // Radio de salida
  {
    const lab = labAbierto(5, 5);
    lab.salida = { fila: 3, columna: 3 };
    assert(enRadioDeSalida(lab, { x: 3.5 + 0.2, z: 3.5 }), 'la salida se detecta a 0,2 celdas');
    assert(!enRadioDeSalida(lab, { x: 3.5 + 1.5, z: 3.5 }), 'la salida no se detecta a 1,5 celdas');
  }

  console.log(`${ok}/${total} ok`);
}

main();
