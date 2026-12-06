/**
 * Construcción de la malla de muros del nodo para el renderer 3D.
 *
 * Los muros son **celdas no transitables** (el mundo no usa muros de arista):
 * cada una se extruye como una caja de 1×1×alto. Las cajas se fusionan en una
 * sola geometría (1 draw call por nodo) y llevan un color por vértice para
 * sombrear caras y aplicar la niebla sin shaders propios.
 */
import type { Celda } from '../world/Celda';
import type { Ambiente } from '../world/ambiente';

export const ALTO_MURO = 0.85;

/** Celda que debe extruirse como muro (agua, cofres y muebles no lo son). */
export function esCeldaMuro(celda: Celda): boolean {
  if (celda.esTransitable) return false;
  if (celda.tipoTerreno === 'agua') return false;
  if (celda.cofre) return false;
  if (celda.mueble) return false;
  if (celda.fachada !== 'ninguna') return false;
  return true;
}

/** Sombra por cara: el sol viene del noreste, así que el sur es la más clara. */
const SOMBRA_CARA = {
  superior: 1,
  norte: 0.72,
  sur: 0.92,
  oeste: 0.66,
  este: 0.82,
} as const;

export interface MallaMuros {
  posiciones: Float32Array;
  normales: Float32Array;
  uvs: Float32Array;
  colores: Float32Array;
  indices: Uint32Array;
  /** Índice de celda (fila * columnas + columna) por vértice. */
  celdas: Int32Array;
  /** Número de cajas (celdas de muro) incluidas. */
  cajas: number;
}

/** Opacidad de niebla 0 (visible) … 1 (oculto) para una celda. */
export function opacidadNiebla(
  celda: Celda,
  ahora: number,
  fadeMs: number,
  ambiente: Ambiente,
): number {
  if (ambiente === 'exterior') return 0;
  if (celda.ultimoAvistamiento > 0) {
    const desde = ahora - celda.ultimoAvistamiento;
    if (desde < 50) return 0;
    return Math.min(1, desde / Math.max(1, fadeMs));
  }
  return 1;
}

interface Acumulador {
  posiciones: number[];
  normales: number[];
  uvs: number[];
  colores: number[];
  indices: number[];
  celdas: number[];
}

function quad(
  acc: Acumulador,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
  normal: [number, number, number],
  sombra: number,
  celda: number,
): void {
  const base = acc.posiciones.length / 3;
  const esquinas: Array<{ p: [number, number, number]; u: number; v: number }> = [
    { p: a, u: 0, v: 0 },
    { p: b, u: 1, v: 0 },
    { p: c, u: 1, v: 1 },
    { p: d, u: 0, v: 1 },
  ];
  for (const { p, u, v } of esquinas) {
    acc.posiciones.push(p[0], p[1], p[2]);
    acc.normales.push(normal[0], normal[1], normal[2]);
    acc.uvs.push(u, v);
    acc.colores.push(sombra, sombra, sombra);
    acc.celdas.push(celda);
  }
  acc.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * Fusiona las celdas de muro en una malla. `filas`/`columnas` definen la
 * rejilla y `alto` la altura de la caja.
 */
export function construirMuros(
  celdas: Celda[][],
  filas: number,
  columnas: number,
  alto: number = ALTO_MURO,
): MallaMuros {
  const acc: Acumulador = { posiciones: [], normales: [], uvs: [], colores: [], indices: [], celdas: [] };
  let cajas = 0;

  for (let fila = 0; fila < filas; fila++) {
    const filaCeldas = celdas[fila];
    if (!filaCeldas) continue;
    for (let columna = 0; columna < columnas; columna++) {
      const celda = filaCeldas[columna];
      if (!celda || !esCeldaMuro(celda)) continue;

      const x0 = columna;
      const x1 = columna + 1;
      const z0 = fila;
      const z1 = fila + 1;
      const y1 = alto;
      const idxCelda = fila * columnas + columna;

      // Superior (+Y)
      quad(acc, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], SOMBRA_CARA.superior, idxCelda);
      // Norte (-Z)
      quad(acc, [x1, 0, z0], [x0, 0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], SOMBRA_CARA.norte, idxCelda);
      // Sur (+Z)
      quad(acc, [x0, 0, z1], [x1, 0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], SOMBRA_CARA.sur, idxCelda);
      // Oeste (-X)
      quad(acc, [x0, 0, z0], [x0, 0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], SOMBRA_CARA.oeste, idxCelda);
      // Este (+X)
      quad(acc, [x1, 0, z1], [x1, 0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], SOMBRA_CARA.este, idxCelda);

      cajas++;
    }
  }

  return {
    posiciones: new Float32Array(acc.posiciones),
    normales: new Float32Array(acc.normales),
    uvs: new Float32Array(acc.uvs),
    colores: new Float32Array(acc.colores),
    indices: new Uint32Array(acc.indices),
    celdas: new Int32Array(acc.celdas),
    cajas,
  };
}
