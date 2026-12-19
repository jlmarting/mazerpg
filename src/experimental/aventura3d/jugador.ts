/**
 * Jugador de la aventura: posición continua, velocidad con aceleración y
 * colisión contra la rejilla de celdas sólidas.
 *
 * No hay motor de físicas ni gravedad: el suelo es plano. El jugador es un
 * círculo de radio 0,26 celdas; cada paso se resuelve por ejes (X y después Z)
 * para que las paredes frenen y las esquinas permitan deslizar.
 */
import type { Laberinto } from './laberinto';

export const RADIO_JUGADOR = 0.26;
export const RADIO_SALIDA = 0.8;
export const VEL_ANDAR = 0.55;
export const VEL_CORRER = 1.1;
export const ACELERACION = 8;
const SUBPASO = 0.2;

export interface Posicion {
  x: number;
  z: number;
}

export interface Jugador extends Posicion {
  velX: number;
  velZ: number;
  rumbo: number;
}

export interface EntradaJugador {
  adelante: boolean;
  atras: boolean;
  izquierda: boolean;
  derecha: boolean;
  correr: boolean;
}

function celdaSolida(lab: Laberinto, fila: number, columna: number): boolean {
  if (fila < 0 || columna < 0 || fila >= lab.filas || columna >= lab.columnas) return true;
  return !lab.celdas[fila][columna].esTransitable;
}

/**
 * Empuja el círculo fuera de las celdas sólidas en un solo eje. Se llama tras
 * avanzar en X y, después, tras avanzar en Z.
 */
function resolverEje(
  lab: Laberinto,
  x: number,
  z: number,
  radio: number,
  eje: 'x' | 'z',
): number {
  const filaMin = Math.floor(z - radio);
  const filaMax = Math.floor(z + radio);
  const colMin = Math.floor(x - radio);
  const colMax = Math.floor(x + radio);

  for (let fila = filaMin; fila <= filaMax; fila++) {
    for (let columna = colMin; columna <= colMax; columna++) {
      if (!celdaSolida(lab, fila, columna)) continue;
      const cercanoX = Math.min(Math.max(x, columna), columna + 1);
      const cercanoZ = Math.min(Math.max(z, fila), fila + 1);
      const dx = x - cercanoX;
      const dz = z - cercanoZ;
      if (dx * dx + dz * dz >= radio * radio) continue;

      if (eje === 'x') {
        x = x < columna + 0.5 ? columna - radio : columna + 1 + radio;
      } else {
        z = z < fila + 0.5 ? fila - radio : fila + 1 + radio;
      }
    }
  }
  return eje === 'x' ? x : z;
}

/** Mueve la posición resolviendo la colisión en subpasos (nunca atraviesa). */
export function resolverMovimiento(
  lab: Laberinto,
  pos: Posicion,
  dx: number,
  dz: number,
  radio: number = RADIO_JUGADOR,
): Posicion {
  let x = pos.x;
  let z = pos.z;
  const distancia = Math.max(Math.abs(dx), Math.abs(dz));
  const pasos = Math.max(1, Math.ceil(distancia / SUBPASO));
  const incX = dx / pasos;
  const incZ = dz / pasos;

  for (let i = 0; i < pasos; i++) {
    x += incX;
    x = resolverEje(lab, x, z, radio, 'x');
    z += incZ;
    z = resolverEje(lab, x, z, radio, 'z');
  }

  return { x, z };
}

/** Primer rumbo con salida desde la celda interior de la entrada. */
function rumboInicial(lab: Laberinto): number {
  const fila = lab.entrada.fila;
  const columna = lab.entrada.columna + 1;
  const candidatos: Array<[number, number, number]> = [
    [0, 1, Math.PI / 2],
    [1, 0, 0],
    [-1, 0, Math.PI],
  ];
  for (const [df, dc, rumbo] of candidatos) {
    const f = fila + df;
    const c = columna + dc;
    if (f >= 0 && c >= 0 && f < lab.filas && c < lab.columnas && lab.celdas[f][c].esTransitable) {
      return rumbo;
    }
  }
  return Math.PI / 2;
}

export function crearJugador(lab: Laberinto): Jugador {
  // Se aparece en la celda interior de la entrada, no en el umbral del borde:
  // así la primera vista es el pasillo y no el canto de un muro.
  return {
    x: lab.entrada.columna + 1.5,
    z: lab.entrada.fila + 0.5,
    velX: 0,
    velZ: 0,
    rumbo: rumboInicial(lab),
  };
}

/** Un paso de simulación: acelera hacia la dirección pedida y resuelve colisión. */
export function avanzarJugador(
  lab: Laberinto,
  jugador: Jugador,
  entrada: EntradaJugador,
  yaw: number,
  dt: number,
): void {
  const avance = (entrada.adelante ? 1 : 0) - (entrada.atras ? 1 : 0);
  const lateral = (entrada.derecha ? 1 : 0) - (entrada.izquierda ? 1 : 0);
  const velocidad = entrada.correr ? VEL_CORRER : VEL_ANDAR;

  let objetivoX = 0;
  let objetivoZ = 0;
  if (avance !== 0 || lateral !== 0) {
    const longitud = Math.hypot(avance, lateral);
    const frenteX = Math.sin(yaw);
    const frenteZ = Math.cos(yaw);
    const derechaX = Math.cos(yaw);
    const derechaZ = -Math.sin(yaw);
    objetivoX = ((frenteX * avance + derechaX * lateral) / longitud) * velocidad;
    objetivoZ = ((frenteZ * avance + derechaZ * lateral) / longitud) * velocidad;
  }

  const k = 1 - Math.exp(-ACELERACION * Math.max(0, dt));
  jugador.velX += (objetivoX - jugador.velX) * k;
  jugador.velZ += (objetivoZ - jugador.velZ) * k;

  const antesX = jugador.x;
  const antesZ = jugador.z;
  const propuestaX = jugador.x + jugador.velX * dt;
  const propuestaZ = jugador.z + jugador.velZ * dt;
  const fin = resolverMovimiento(lab, { x: jugador.x, z: jugador.z }, jugador.velX * dt, jugador.velZ * dt);

  if (Math.abs(fin.x - propuestaX) > 1e-6) jugador.velX = 0;
  if (Math.abs(fin.z - propuestaZ) > 1e-6) jugador.velZ = 0;

  jugador.x = fin.x;
  jugador.z = fin.z;

  const avanceRealX = jugador.x - antesX;
  const avanceRealZ = jugador.z - antesZ;
  if (Math.hypot(avanceRealX, avanceRealZ) > 1e-5) {
    jugador.rumbo = Math.atan2(avanceRealX, avanceRealZ);
  }
}

export function enRadioDeSalida(lab: Laberinto, pos: Posicion, radio: number = RADIO_SALIDA): boolean {
  const centroX = lab.salida.columna + 0.5;
  const centroZ = lab.salida.fila + 0.5;
  return Math.hypot(pos.x - centroX, pos.z - centroZ) <= radio;
}
