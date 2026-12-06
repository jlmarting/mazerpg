/**
 * Suelo 3D como geometría por celda.
 *
 * En vez de un plano único se genera un quad por celda transitable (o no
 * extruida como muro), con UVs que recortan su región exacta de la textura
 * del nodo. El resultado es el mismo arte del cache 2D, pero con geometría
 * real: permite luz y sombra por celda y prepara desniveles futuros.
 */
export interface MallaSuelo {
  posiciones: Float32Array;
  normales: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Índice de celda (fila * columnas + columna) de cada quad. */
  celdas: Int32Array;
  /** Número de quads (celdas incluidas). */
  quads: number;
}

/**
 * Construye la malla del suelo. `incluir` decide qué celdas llevan quad (las
 * que no se extruyen como muro). `filas`/`columnas` definen las UVs.
 */
export function construirSuelo(
  filas: number,
  columnas: number,
  incluir: (fila: number, columna: number) => boolean,
): MallaSuelo {
  const posiciones: number[] = [];
  const normales: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const celdas: number[] = [];
  let quads = 0;

  const ancho = Math.max(1, columnas);
  const alto = Math.max(1, filas);

  for (let fila = 0; fila < filas; fila++) {
    for (let columna = 0; columna < columnas; columna++) {
      if (!incluir(fila, columna)) continue;

      const x0 = columna;
      const x1 = columna + 1;
      const z0 = fila;
      const z1 = fila + 1;
      const u0 = columna / ancho;
      const u1 = (columna + 1) / ancho;
      // La textura del nodo tiene el canvas volcado (flipY): fila 0 arriba → v=1.
      const v0 = 1 - (fila + 1) / alto;
      const v1 = 1 - fila / alto;

      const base = posiciones.length / 3;
      // A (noroeste), D (suroeste), C (sureste), B (noreste): normal +Y.
      posiciones.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0);
      normales.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      uvs.push(u0, v1, u0, v0, u1, v0, u1, v1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      celdas.push(fila * columnas + columna);
      quads++;
    }
  }

  return {
    posiciones: new Float32Array(posiciones),
    normales: new Float32Array(normales),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    celdas: new Int32Array(celdas),
    quads,
  };
}
