/**
 * Laberinto perfecto de la aventura 3D.
 *
 * Rejilla de dimensión impar: los corredores viven en índices impares y las
 * celdas pares hacen de roca maciza. El algoritmo es un *recursive backtracker*
 * iterativo sobre la rejilla gruesa, así que el resultado es un árbol: hay un
 * único camino entre cualquier par de celdas y ningún ciclo.
 *
 * La entrada se abre en el borde oeste y la salida en la celda de borde más
 * lejana por BFS. Las zonas se reparten por cuádrantes y Voronoi (BFS
 * multi-fuente) para que el laberinto no sea uniforme.
 */
import { Celda } from '../../world/Celda';
import { eliminarMurosEntre, mulberry32 } from '../../world/generation';

export type ZonaId = 0 | 1 | 2 | 3;

export const ZONAS: readonly ZonaId[] = [0, 1, 2, 3];

export interface CeldaCoord {
  fila: number;
  columna: number;
}

export interface Laberinto {
  filas: number;
  columnas: number;
  semilla: number;
  celdas: Celda[][];
  entrada: CeldaCoord;
  salida: CeldaCoord;
  distancia: number;
  zonas: ZonaId[][];
}

export interface OpcionesLaberinto {
  filas?: number;
  columnas?: number;
  semilla?: number;
}

const TAMANO_MINIMO = 15;
const INTENTOS_MAXIMOS = 24;

function ajustarDimension(valor: number | undefined): number {
  const pedido = Number.isFinite(valor) ? Math.floor(valor as number) : TAMANO_MINIMO;
  let dimension = Math.max(TAMANO_MINIMO, pedido);
  if (dimension % 2 === 0) dimension += 1;
  return dimension;
}

function crearMapa(filas: number, columnas: number): Celda[][] {
  const mapa: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    mapa[f] = [];
    for (let c = 0; c < columnas; c++) mapa[f][c] = new Celda(f, c);
  }
  return mapa;
}

function esCorredor(fila: number, columna: number): boolean {
  return fila % 2 === 1 && columna % 2 === 1;
}

/** Recursive backtracker iterativo: talla corredores y deja roca alrededor. */
function tallarCorredores(rng: () => number, celdas: Celda[][], filas: number, columnas: number): void {
  const pila: CeldaCoord[] = [{ fila: 1, columna: 1 }];
  const visitadas = new Set<number>();
  const clave = (f: number, c: number): number => f * columnas + c;

  celdas[1][1].esTransitable = true;
  visitadas.add(clave(1, 1));

  while (pila.length > 0) {
    const actual = pila[pila.length - 1];
    const vecinos: CeldaCoord[] = [];
    for (const [df, dc] of [[-2, 0], [2, 0], [0, -2], [0, 2]] as const) {
      const f = actual.fila + df;
      const c = actual.columna + dc;
      if (f < 1 || c < 1 || f >= filas - 1 || c >= columnas - 1) continue;
      if (visitadas.has(clave(f, c))) continue;
      vecinos.push({ fila: f, columna: c });
    }
    if (vecinos.length === 0) {
      pila.pop();
      continue;
    }
    const elegido = vecinos[Math.floor(rng() * vecinos.length)];
    const intermedia = {
      fila: Math.round((actual.fila + elegido.fila) / 2),
      columna: Math.round((actual.columna + elegido.columna) / 2),
    };
    celdas[intermedia.fila][intermedia.columna].esTransitable = true;
    celdas[elegido.fila][elegido.columna].esTransitable = true;
    visitadas.add(clave(elegido.fila, elegido.columna));
    pila.push(elegido);
  }
}

/** Abre una celda de borde y la conecta a su vecina interior. */
function abrirBorde(celdas: Celda[][], interior: CeldaCoord, exterior: CeldaCoord): void {
  celdas[exterior.fila][exterior.columna].esTransitable = true;
  eliminarMurosEntre(celdas[interior.fila][interior.columna], celdas[exterior.fila][exterior.columna]);
}

/** Deja el bitmask coherente con las celdas transitables. */
function sincronizarMuros(celdas: Celda[][], filas: number, columnas: number): void {
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (!celdas[f][c].esTransitable) continue;
      if (f + 1 < filas && celdas[f + 1][c].esTransitable) {
        eliminarMurosEntre(celdas[f][c], celdas[f + 1][c]);
      }
      if (c + 1 < columnas && celdas[f][c + 1].esTransitable) {
        eliminarMurosEntre(celdas[f][c], celdas[f][c + 1]);
      }
    }
  }
}

function bfs(
  celdas: Celda[][],
  filas: number,
  columnas: number,
  desde: CeldaCoord,
): number[][] {
  const distancias: number[][] = [];
  for (let f = 0; f < filas; f++) {
    distancias[f] = [];
    for (let c = 0; c < columnas; c++) distancias[f][c] = -1;
  }
  if (!celdas[desde.fila]?.[desde.columna]?.esTransitable) return distancias;

  const cola: CeldaCoord[] = [desde];
  distancias[desde.fila][desde.columna] = 0;
  let cabeza = 0;
  while (cabeza < cola.length) {
    const actual = cola[cabeza++];
    const d = distancias[actual.fila][actual.columna];
    const pasos = [
      [actual.fila - 1, actual.columna],
      [actual.fila + 1, actual.columna],
      [actual.fila, actual.columna - 1],
      [actual.fila, actual.columna + 1],
    ] as const;
    for (const [f, c] of pasos) {
      if (f < 0 || c < 0 || f >= filas || c >= columnas) continue;
      if (!celdas[f][c].esTransitable) continue;
      if (distancias[f][c] !== -1) continue;
      distancias[f][c] = d + 1;
      cola.push({ fila: f, columna: c });
    }
  }
  return distancias;
}

/**
 * Elige la salida: la celda de corredor de la última línea (fila o columna
 * `n-2`) más lejana por BFS. Abrir su borde añade una hoja y no puede crear
 * un ciclo.
 */
function elegirSalida(
  celdas: Celda[][],
  filas: number,
  columnas: number,
  distancia: number[][],
): CeldaCoord {
  let mejor: CeldaCoord = { fila: filas - 2, columna: columnas - 2 };
  let mejorDistancia = -1;
  for (let f = 1; f < filas - 1; f += 2) {
    for (let c = 1; c < columnas - 1; c += 2) {
      if (!esCorredor(f, c)) continue;
      if (f !== filas - 2 && c !== columnas - 2) continue;
      const d = distancia[f][c];
      if (d > mejorDistancia) {
        mejorDistancia = d;
        mejor = { fila: f, columna: c };
      }
    }
  }
  return mejor;
}

/** Convierte la celda interior de salida en su celda de borde. */
function bordeDeSalida(interior: CeldaCoord, filas: number, columnas: number): CeldaCoord {
  if (interior.fila === filas - 2) return { fila: filas - 1, columna: interior.columna };
  return { fila: interior.fila, columna: columnas - 1 };
}

function corredores(celdas: Celda[][], filas: number, columnas: number): CeldaCoord[] {
  const lista: CeldaCoord[] = [];
  for (let f = 1; f < filas - 1; f += 2) {
    for (let c = 1; c < columnas - 1; c += 2) {
      if (esCorredor(f, c) && celdas[f][c].esTransitable) lista.push({ fila: f, columna: c });
    }
  }
  return lista;
}

/**
 * Cuatro zonas por cuádrantes: una semilla de corredor por cuadrante y Voronoi
 * por BFS sobre toda la rejilla (los muros heredan la zona más cercana).
 */
export function asignarZonas(celdas: Celda[][], semilla: number): ZonaId[][] {
  const filas = celdas.length;
  const columnas = filas > 0 ? celdas[0].length : 0;
  const rng = mulberry32(semilla ^ 0x9e3779b9);
  const candidatos = corredores(celdas, filas, columnas);
  const mitadFila = Math.ceil(filas / 2);
  const mitadColumna = Math.ceil(columnas / 2);

  const cuadrantes: Array<[number, number]> = [[0, 0], [0, 1], [1, 0], [1, 1]];
  const semillas: CeldaCoord[] = [];
  for (const [qf, qc] of cuadrantes) {
    const delCuadrante = candidatos.filter(
      (p) => (p.fila < mitadFila ? 0 : 1) === qf && (p.columna < mitadColumna ? 0 : 1) === qc,
    );
    const pool = delCuadrante.length > 0 ? delCuadrante : candidatos;
    if (pool.length === 0) return Array.from({ length: filas }, () => Array<ZonaId>(columnas).fill(0));
    semillas.push(pool[Math.floor(rng() * pool.length)]);
  }

  const zonas: ZonaId[][] = [];
  const distancia: number[][] = [];
  for (let f = 0; f < filas; f++) {
    zonas[f] = Array<ZonaId>(columnas).fill(0);
    distancia[f] = Array<number>(columnas).fill(-1);
  }

  const cola: CeldaCoord[] = [];
  semillas.forEach((semillaCelda, zona) => {
    if (distancia[semillaCelda.fila][semillaCelda.columna] !== -1) return;
    distancia[semillaCelda.fila][semillaCelda.columna] = 0;
    zonas[semillaCelda.fila][semillaCelda.columna] = zona as ZonaId;
    cola.push(semillaCelda);
  });

  let cabeza = 0;
  while (cabeza < cola.length) {
    const actual = cola[cabeza++];
    const zonaActual = zonas[actual.fila][actual.columna];
    const d = distancia[actual.fila][actual.columna];
    const pasos = [
      [actual.fila - 1, actual.columna],
      [actual.fila + 1, actual.columna],
      [actual.fila, actual.columna - 1],
      [actual.fila, actual.columna + 1],
    ] as const;
    for (const [f, c] of pasos) {
      if (f < 0 || c < 0 || f >= filas || c >= columnas) continue;
      if (distancia[f][c] !== -1) continue;
      distancia[f][c] = d + 1;
      zonas[f][c] = zonaActual;
      cola.push({ fila: f, columna: c });
    }
  }

  return zonas;
}

export function esTransitable(lab: Laberinto, fila: number, columna: number): boolean {
  if (fila < 0 || columna < 0 || fila >= lab.filas || columna >= lab.columnas) return false;
  return lab.celdas[fila][columna].esTransitable;
}

export function bfsDistancias(lab: Laberinto, desde: CeldaCoord): number[][] {
  return bfs(lab.celdas, lab.filas, lab.columnas, desde);
}

export function contarPasillos(lab: Laberinto): { transitables: number; pasillos: number } {
  let transitables = 0;
  let pasillos = 0;
  for (let f = 0; f < lab.filas; f++) {
    for (let c = 0; c < lab.columnas; c++) {
      if (!lab.celdas[f][c].esTransitable) continue;
      transitables++;
      if (f + 1 < lab.filas && lab.celdas[f + 1][c].esTransitable) pasillos++;
      if (c + 1 < lab.columnas && lab.celdas[f][c + 1].esTransitable) pasillos++;
    }
  }
  return { transitables, pasillos };
}

export function generarLaberinto(opciones: OpcionesLaberinto = {}): Laberinto {
  const filas = ajustarDimension(opciones.filas);
  const columnas = ajustarDimension(opciones.columnas);
  const umbral = Math.floor(0.6 * (filas + columnas));
  const semillaInicial = Number.isFinite(opciones.semilla)
    ? (opciones.semilla as number) >>> 0
    : (Math.random() * 0x100000000) >>> 0;

  let semilla = semillaInicial;
  let resultado: Laberinto | null = null;

  for (let intento = 0; intento < INTENTOS_MAXIMOS; intento++) {
    const rng = mulberry32(semilla);
    const celdas = crearMapa(filas, columnas);
    tallarCorredores(rng, celdas, filas, columnas);

    const entradaInterior: CeldaCoord = { fila: 1, columna: 1 };
    const entrada: CeldaCoord = { fila: 1, columna: 0 };
    abrirBorde(celdas, entradaInterior, entrada);
    sincronizarMuros(celdas, filas, columnas);

    const distanciasEntrada = bfs(celdas, filas, columnas, entrada);
    const salidaInterior = elegirSalida(celdas, filas, columnas, distanciasEntrada);
    const salida = bordeDeSalida(salidaInterior, filas, columnas);
    abrirBorde(celdas, salidaInterior, salida);
    sincronizarMuros(celdas, filas, columnas);

    const distancias = bfs(celdas, filas, columnas, entrada);
    const distancia = distancias[salida.fila][salida.columna];

    resultado = {
      filas,
      columnas,
      semilla,
      celdas,
      entrada,
      salida,
      distancia: Math.max(0, distancia),
      zonas: asignarZonas(celdas, semilla),
    };

    if (distancia >= umbral) return resultado;
    semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0;
  }

  return resultado as Laberinto;
}
