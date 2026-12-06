/**
 * Suelo 3D como geometría por celda, con altura y escalones.
 *
 * Cada celda incluida aporta un quad a su altura. Donde dos celdas incluidas
 * tienen alturas distintas se añade una **contrahuella** (riser) vertical, para
 * que el desnivel no quede hueco. La niebla se aplica por vértice: cada vértice
 * guarda su esquina (para el suavizado entre celdas) y su celda (para el modo
 * duro).
 */
export interface MallaSuelo {
  posiciones: Float32Array;
  normales: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Esquina (fila * (columnas+1) + columna) de cada vértice. */
  esquinas: Int32Array;
  /** Celda de cada vértice (para la niebla sin suavizado). */
  celdasVertice: Int32Array;
  /** Brillo base por vértice (1 = suelo, <1 = contrahuella). */
  base: Float32Array;
  /** Celda de cada quad. */
  celdas: Int32Array;
  quads: number;
  risers: number;
}

export type AlturaCelda = (fila: number, columna: number) => number;

export function construirSuelo(
  filas: number,
  columnas: number,
  incluir: (fila: number, columna: number) => boolean,
  altura: AlturaCelda = () => 0,
): MallaSuelo {
  const posiciones: number[] = [];
  const normales: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const esquinas: number[] = [];
  const celdasVertice: number[] = [];
  const base: number[] = [];
  const celdas: number[] = [];
  let quads = 0;
  let risers = 0;

  const ancho = Math.max(1, columnas);
  const alto = Math.max(1, filas);
  const columnasEsquina = columnas + 1;

  const anadir = (
    puntos: Array<[number, number, number]>,
    uv: Array<[number, number]>,
    normal: [number, number, number],
    brillo: number,
    esq: number[],
    celda: number,
  ) => {
    const primero = posiciones.length / 3;
    for (let i = 0; i < 4; i++) {
      const [x, y, z] = puntos[i];
      posiciones.push(x, y, z);
      normales.push(normal[0], normal[1], normal[2]);
      uvs.push(uv[i][0], uv[i][1]);
      esquinas.push(esq[i]);
      celdasVertice.push(celda);
      base.push(brillo, brillo, brillo);
    }
    indices.push(primero, primero + 1, primero + 2, primero, primero + 2, primero + 3);
  };

  for (let fila = 0; fila < filas; fila++) {
    for (let columna = 0; columna < columnas; columna++) {
      if (!incluir(fila, columna)) continue;

      const x0 = columna;
      const x1 = columna + 1;
      const z0 = fila;
      const z1 = fila + 1;
      const y = altura(fila, columna);
      const u0 = columna / ancho;
      const u1 = (columna + 1) / ancho;
      const v0 = 1 - (fila + 1) / alto;
      const v1 = 1 - fila / alto;
      const celda = fila * columnas + columna;

      // Quad horizontal (A noroeste, D suroeste, C sureste, B noreste).
      anadir(
        [[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]],
        [[u0, v1], [u0, v0], [u1, v0], [u1, v1]],
        [0, 1, 0],
        1,
        [
          fila * columnasEsquina + columna,
          (fila + 1) * columnasEsquina + columna,
          (fila + 1) * columnasEsquina + columna + 1,
          fila * columnasEsquina + columna + 1,
        ],
        celda,
      );
      celdas.push(celda);
      quads++;

      // Contrahuella este (con la celda de la derecha).
      if (columna + 1 < columnas && incluir(fila, columna + 1)) {
        const yVecino = altura(fila, columna + 1);
        if (yVecino !== y) {
          const yMin = Math.min(y, yVecino);
          const yMax = Math.max(y, yVecino);
          const esqA = fila * columnasEsquina + columna + 1;
          const esqB = (fila + 1) * columnasEsquina + columna + 1;
          if (y > yVecino) {
            anadir(
              [[x1, yMin, z1], [x1, yMin, z0], [x1, yMax, z0], [x1, yMax, z1]],
              [[u1, v0], [u1, v0], [u1, v1], [u1, v1]],
              [1, 0, 0],
              0.78,
              [esqB, esqA, esqA, esqB],
              celda,
            );
          } else {
            anadir(
              [[x1, yMin, z0], [x1, yMin, z1], [x1, yMax, z1], [x1, yMax, z0]],
              [[u1, v0], [u1, v0], [u1, v1], [u1, v1]],
              [-1, 0, 0],
              0.78,
              [esqA, esqB, esqB, esqA],
              celda,
            );
          }
          risers++;
        }
      }

      // Contrahuella sur (con la celda de abajo).
      if (fila + 1 < filas && incluir(fila + 1, columna)) {
        const yVecino = altura(fila + 1, columna);
        if (yVecino !== y) {
          const yMin = Math.min(y, yVecino);
          const yMax = Math.max(y, yVecino);
          const esqA = (fila + 1) * columnasEsquina + columna;
          const esqB = (fila + 1) * columnasEsquina + columna + 1;
          if (y > yVecino) {
            anadir(
              [[x0, yMin, z1], [x1, yMin, z1], [x1, yMax, z1], [x0, yMax, z1]],
              [[u0, v0], [u1, v0], [u1, v1], [u0, v1]],
              [0, 0, 1],
              0.78,
              [esqA, esqB, esqB, esqA],
              celda,
            );
          } else {
            anadir(
              [[x1, yMin, z1], [x0, yMin, z1], [x0, yMax, z1], [x1, yMax, z1]],
              [[u1, v0], [u0, v0], [u0, v1], [u1, v1]],
              [0, 0, -1],
              0.78,
              [esqB, esqA, esqA, esqB],
              celda,
            );
          }
          risers++;
        }
      }
    }
  }

  return {
    posiciones: new Float32Array(posiciones),
    normales: new Float32Array(normales),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    esquinas: new Int32Array(esquinas),
    celdasVertice: new Int32Array(celdasVertice),
    base: new Float32Array(base),
    celdas: new Int32Array(celdas),
    quads,
    risers,
  };
}
