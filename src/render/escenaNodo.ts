/**
 * Geometría de muros para el 3D con topología de superficies.
 *
 * En vez de una caja por celda, se emiten:
 *   - **lados** solo donde el muro toca suelo (las caras interiores o contra
 *     otro muro no se dibujan);
 *   - **tapa** para cada celda de muro (el suelo que se ve desde arriba),
 *     con UVs alineadas al mundo para que el material no se reinicie en cada
 *     celda.
 *
 * Las UVs también van alineadas al mundo en los lados: los ladrillos
 * continúan de una celda a la siguiente.
 */
import type { Celda } from '../world/Celda';

export const ALTO_MURO = 0.85;
const ESCALA_UV = 2;

/** Celda que debe extruirse como muro (agua, cofres y muebles no lo son). */
export function esCeldaMuro(celda: Celda): boolean {
  if (celda.esTransitable) return false;
  if (celda.tipoTerreno === 'agua') return false;
  if (celda.cofre) return false;
  if (celda.mueble) return false;
  if (celda.fachada !== 'ninguna') return false;
  return true;
}

const SOMBRA_CARA = {
  superior: 1,
  norte: 0.72,
  sur: 0.92,
  oeste: 0.66,
  este: 0.82,
} as const;

export interface ParteMuros {
  posiciones: Float32Array;
  normales: Float32Array;
  uvs: Float32Array;
  colores: Float32Array;
  indices: Uint32Array;
  /** Índice de celda (fila * columnas + columna) por vértice. */
  celdas: Int32Array;
}

export interface MallaMuros {
  lados: ParteMuros;
  tapas: ParteMuros;
  /** Celdas de muro procesadas. */
  cajas: number;
}

interface Acumulador {
  posiciones: number[];
  normales: number[];
  uvs: number[];
  colores: number[];
  indices: number[];
  celdas: number[];
}

function vacio(): Acumulador {
  return { posiciones: [], normales: [], uvs: [], colores: [], indices: [], celdas: [] };
}

interface Vertice {
  p: [number, number, number];
  uv: [number, number];
}

function quad(
  acc: Acumulador,
  a: Vertice,
  b: Vertice,
  c: Vertice,
  d: Vertice,
  normal: [number, number, number],
  sombra: number,
  celda: number,
): void {
  const base = acc.posiciones.length / 3;
  for (const v of [a, b, c, d]) {
    acc.posiciones.push(v.p[0], v.p[1], v.p[2]);
    acc.normales.push(normal[0], normal[1], normal[2]);
    acc.uvs.push(v.uv[0], v.uv[1]);
    acc.colores.push(sombra, sombra, sombra);
    acc.celdas.push(celda);
  }
  acc.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function cerrar(acc: Acumulador): ParteMuros {
  return {
    posiciones: new Float32Array(acc.posiciones),
    normales: new Float32Array(acc.normales),
    uvs: new Float32Array(acc.uvs),
    colores: new Float32Array(acc.colores),
    indices: new Uint32Array(acc.indices),
    celdas: new Int32Array(acc.celdas),
  };
}

/**
 * Fusiona los muros. `incluir(fila, columna)` dice si una celda es suelo
 * (la misma condición que usa la malla del suelo): solo se dibujan las caras
 * que dan a esas celdas.
 */
export function construirMuros(
  celdas: Celda[][],
  filas: number,
  columnas: number,
  alto: number = ALTO_MURO,
  incluir: (fila: number, columna: number) => boolean = () => false,
): MallaMuros {
  const lados = vacio();
  const tapas = vacio();
  let cajas = 0;

  const esPiso = (f: number, c: number): boolean => {
    if (f < 0 || c < 0 || f >= filas || c >= columnas) return false;
    return incluir(f, c);
  };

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
      const uX0 = x0 / ESCALA_UV;
      const uX1 = x1 / ESCALA_UV;
      const uZ0 = z0 / ESCALA_UV;
      const uZ1 = z1 / ESCALA_UV;
      const v0 = 0;
      const v1 = y1 / ESCALA_UV;

      // Tapa (siempre): es la superficie que se ve desde arriba.
      quad(
        tapas,
        { p: [x0, y1, z0], uv: [uX0, uZ0] },
        { p: [x0, y1, z1], uv: [uX0, uZ1] },
        { p: [x1, y1, z1], uv: [uX1, uZ1] },
        { p: [x1, y1, z0], uv: [uX1, uZ0] },
        [0, 1, 0],
        SOMBRA_CARA.superior,
        idxCelda,
      );

      // Lado norte: solo si al norte hay suelo.
      if (esPiso(fila - 1, columna)) {
        quad(
          lados,
          { p: [x1, 0, z0], uv: [uX1, v0] },
          { p: [x0, 0, z0], uv: [uX0, v0] },
          { p: [x0, y1, z0], uv: [uX0, v1] },
          { p: [x1, y1, z0], uv: [uX1, v1] },
          [0, 0, -1],
          SOMBRA_CARA.norte,
          idxCelda,
        );
      }
      // Lado sur.
      if (esPiso(fila + 1, columna)) {
        quad(
          lados,
          { p: [x0, 0, z1], uv: [uX0, v0] },
          { p: [x1, 0, z1], uv: [uX1, v0] },
          { p: [x1, y1, z1], uv: [uX1, v1] },
          { p: [x0, y1, z1], uv: [uX0, v1] },
          [0, 0, 1],
          SOMBRA_CARA.sur,
          idxCelda,
        );
      }
      // Lado oeste.
      if (esPiso(fila, columna - 1)) {
        quad(
          lados,
          { p: [x0, 0, z0], uv: [uZ0, v0] },
          { p: [x0, 0, z1], uv: [uZ1, v0] },
          { p: [x0, y1, z1], uv: [uZ1, v1] },
          { p: [x0, y1, z0], uv: [uZ0, v1] },
          [-1, 0, 0],
          SOMBRA_CARA.oeste,
          idxCelda,
        );
      }
      // Lado este.
      if (esPiso(fila, columna + 1)) {
        quad(
          lados,
          { p: [x1, 0, z1], uv: [uZ1, v0] },
          { p: [x1, 0, z0], uv: [uZ0, v0] },
          { p: [x1, y1, z0], uv: [uZ0, v1] },
          { p: [x1, y1, z1], uv: [uZ1, v1] },
          [1, 0, 0],
          SOMBRA_CARA.este,
          idxCelda,
        );
      }

      cajas++;
    }
  }

  return { lados: cerrar(lados), tapas: cerrar(tapas), cajas };
}
