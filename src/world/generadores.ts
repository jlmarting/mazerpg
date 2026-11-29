import { Celda } from './Celda';
import { generarLaberintoBSP, mulberry32, type SalaBSP } from './generation';
import { poblarObjetosAmbiente } from './objetosAmbiente';
import { poblarTesoros } from './poblarTesoros';
import type { GenSpec } from './mundo';

export { mulberry32 };

export type GeneradorFn = (
  rng: () => number,
  filas: number,
  columnas: number,
  params: Record<string, number | string>,
  salas?: SalaBSP[],
) => Celda[][];

function crearMapaVacio(filas: number, columnas: number): Celda[][] {
  const mapa: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    mapa[f] = [];
    for (let c = 0; c < columnas; c++) {
      mapa[f][c] = new Celda(f, c);
    }
  }
  return mapa;
}

function conectarTransitables(mapa: Celda[][]): void {
  const filas = mapa.length;
  const columnas = filas > 0 ? mapa[0].length : 0;
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (!mapa[f][c].esTransitable) continue;
      if (f + 1 < filas && mapa[f + 1][c].esTransitable) {
        mapa[f][c].muros.inferior = false;
        mapa[f + 1][c].muros.superior = false;
      }
      if (c + 1 < columnas && mapa[f][c + 1].esTransitable) {
        mapa[f][c].muros.derecho = false;
        mapa[f][c + 1].muros.izquierdo = false;
      }
    }
  }
}

export function generarMazmorra(
  rng: () => number,
  filas: number,
  columnas: number,
  _params: Record<string, number | string>,
  salas?: SalaBSP[],
): Celda[][] {
  const mapa = crearMapaVacio(filas, columnas);
  generarLaberintoBSP(mapa, rng, salas);
  return mapa;
}

export function generarAbierto(
  rng: () => number,
  filas: number,
  columnas: number,
  _params: Record<string, number | string>,
): Celda[][] {
  const mapa = crearMapaVacio(filas, columnas);
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      mapa[f][c].esTransitable = rng() > 0.25;
    }
  }
  conectarTransitables(mapa);
  sellarComponentesAisladas(mapa);
  return mapa;
}

/**
 * Deja sólo la componente transitable más grande. Las bolsas menores quedan
 * inalcanzables (ni el jugador ni los enemigos pueden llegar), así que se sellan.
 * Debe llamarse después de `conectarTransitables`.
 */
function sellarComponentesAisladas(mapa: Celda[][]): void {
  const filas = mapa.length;
  const columnas = filas > 0 ? mapa[0].length : 0;
  const vistos = new Set<number>();
  let mayor: number[] = [];

  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      const inicio = f * columnas + c;
      if (!mapa[f][c].esTransitable || vistos.has(inicio)) continue;
      const componente: number[] = [];
      const pila: Array<[number, number]> = [[f, c]];
      vistos.add(inicio);
      while (pila.length > 0) {
        const [pf, pc] = pila.pop()!;
        componente.push(pf * columnas + pc);
        const vecinos: Array<[number, number]> = [
          [pf - 1, pc], [pf + 1, pc], [pf, pc - 1], [pf, pc + 1],
        ];
        for (const [nf, nc] of vecinos) {
          if (nf < 0 || nc < 0 || nf >= filas || nc >= columnas) continue;
          const indice = nf * columnas + nc;
          if (vistos.has(indice) || !mapa[nf][nc].esTransitable) continue;
          vistos.add(indice);
          pila.push([nf, nc]);
        }
      }
      if (componente.length > mayor.length) mayor = componente;
    }
  }

  const conservar = new Set(mayor);
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (mapa[f][c].esTransitable && !conservar.has(f * columnas + c)) {
        mapa[f][c].esTransitable = false;
      }
    }
  }
}

export function generarPlanta(
  rng: () => number,
  filas: number,
  columnas: number,
  _params: Record<string, number | string>,
): Celda[][] {
  const mapa = crearMapaVacio(filas, columnas);
  const paso = 6;
  let anterior: { f: number; c: number } | null = null;

  for (let f0 = 1; f0 + 3 < filas; f0 += paso) {
    for (let c0 = 1; c0 + 3 < columnas; c0 += paso) {
      const alto = 2 + Math.floor(rng() * 3);
      const ancho = 2 + Math.floor(rng() * 3);
      const centro = { f: f0 + Math.floor(alto / 2), c: c0 + Math.floor(ancho / 2) };

      for (let f = f0; f < f0 + alto && f < filas; f++) {
        for (let c = c0; c < c0 + ancho && c < columnas; c++) {
          mapa[f][c].esTransitable = true;
        }
      }

      if (anterior) {
        let fActual = anterior.f;
        while (fActual !== centro.f) {
          fActual += fActual < centro.f ? 1 : -1;
          mapa[fActual][anterior.c].esTransitable = true;
        }
        let cActual = anterior.c;
        while (cActual !== centro.c) {
          cActual += cActual < centro.c ? 1 : -1;
          mapa[centro.f][cActual].esTransitable = true;
        }
      }
      anterior = centro;
    }
  }

  conectarTransitables(mapa);
  return mapa;
}

// --- Planta v2: plano de vivienda contenido (retícula de habitaciones con puertas) ---

/** Tamaño interior de cada habitación (celdas) y grosor de tabique. */
export const ANCHO_HABITACION = 4;
export const ALTO_HABITACION = 3;
export const GROSOR_PARED = 1;

export interface DimensionesPlanta {
  filas: number;
  columnas: number;
}

const TIPOS_HABITACION: ReadonlyArray<{ piezas: string[] }> = [
  { piezas: ['cama'] },
  { piezas: ['chimenea', 'estante'] },
  { piezas: ['mesa', 'silla'] },
  { piezas: ['estante', 'silla'] },
];

/** Dimensiones contenidas que ocupa una casa con la retícula de habitaciones pedida. */
export function dimensionesPlanta(params: Record<string, number | string>): DimensionesPlanta {
  const hx = Math.max(1, Math.floor(Number(params.habitacionesX) || 1));
  const hy = Math.max(1, Math.floor(Number(params.habitacionesY) || 1));
  return {
    filas: hy * (ALTO_HABITACION + GROSOR_PARED) + GROSOR_PARED,
    columnas: hx * (ANCHO_HABITACION + GROSOR_PARED) + GROSOR_PARED,
  };
}

/**
 * Plano de casa: retícula de habitaciones separadas por tabiques con una puerta por
 * tabique compartido. Perímetro exterior cerrado (sin exteriores). Una puerta aleatoria
 * (sembrada) por tabique garantiza que todas las habitaciones quedan conectadas.
 */
export function generarPlantaHabitaciones(
  rng: () => number,
  filas: number,
  columnas: number,
  params: Record<string, number | string>,
): Celda[][] {
  const mapa = crearMapaVacio(filas, columnas);
  const pasoF = ALTO_HABITACION + GROSOR_PARED;
  const pasoC = ANCHO_HABITACION + GROSOR_PARED;
  const hx = Math.max(1, Math.floor((columnas - GROSOR_PARED) / pasoC));
  const hy = Math.max(1, Math.floor((filas - GROSOR_PARED) / pasoF));
  void params;

  const esPared = (f: number, c: number): boolean =>
    f % pasoF < GROSOR_PARED || c % pasoC < GROSOR_PARED;

  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (!esPared(f, c)) mapa[f][c].esTransitable = true;
    }
  }

  // Una puerta por tabique compartido (horizontal entre habitaciones vecinas en columna,
  // vertical entre habitaciones vecinas en fila). La puerta es una celda del tabique.
  const puertas: Array<{ f: number; c: number }> = [];
  for (let i = 0; i < hy; i++) {
    for (let j = 0; j < hx; j++) {
      if (j + 1 < hx) {
        const colPared = (j + 1) * pasoC;
        const filaPuerta = i * pasoF + GROSOR_PARED + Math.floor(rng() * ALTO_HABITACION);
        mapa[filaPuerta][colPared].esTransitable = true;
        mapa[filaPuerta][colPared].sueloDecor = 'madera';
        puertas.push({ f: filaPuerta, c: colPared });
      }
      if (i + 1 < hy) {
        const filaPared = (i + 1) * pasoF;
        const colPuerta = j * pasoC + GROSOR_PARED + Math.floor(rng() * ANCHO_HABITACION);
        mapa[filaPared][colPuerta].esTransitable = true;
        mapa[filaPared][colPuerta].sueloDecor = 'madera';
        puertas.push({ f: filaPared, c: colPuerta });
      }
    }
  }

  conectarTransitables(mapa);

  // Suelo decorativo por habitación, alfombras ocasionales y mobiliario determinista.
  const prohibido = new Set<string>();
  for (const d of puertas) {
    prohibido.add(`${d.f},${d.c}`);
    prohibido.add(`${d.f - 1},${d.c}`);
    prohibido.add(`${d.f + 1},${d.c}`);
    prohibido.add(`${d.f},${d.c - 1}`);
    prohibido.add(`${d.f},${d.c + 1}`);
  }
  for (let i = 0; i < hy; i++) {
    for (let j = 0; j < hx; j++) {
      const fila0 = i * pasoF + GROSOR_PARED;
      const col0 = j * pasoC + GROSOR_PARED;
      const material: 'madera' | 'baldosa' = rng() < 0.5 ? 'madera' : 'baldosa';
      const celdasHab: Array<{ f: number; c: number }> = [];
      for (let f = fila0; f < fila0 + ALTO_HABITACION; f++) {
        for (let c = col0; c < col0 + ANCHO_HABITACION; c++) {
          if (mapa[f][c].esTransitable) {
            mapa[f][c].sueloDecor = material;
            celdasHab.push({ f, c });
          }
        }
      }
      const tipo = TIPOS_HABITACION[Math.floor(rng() * TIPOS_HABITACION.length)];
      let colocadas = 0;
      for (const { f, c } of celdasHab) {
        if (colocadas >= tipo.piezas.length) break;
        if (prohibido.has(`${f},${c}`) || mapa[f][c].mueble) continue;
        mapa[f][c].mueble = tipo.piezas[colocadas];
        mapa[f][c].esTransitable = false;
        colocadas++;
      }
      if (rng() < 0.5) {
        const cf = fila0 + Math.floor(ALTO_HABITACION / 2);
        const cc = col0 + Math.floor(ANCHO_HABITACION / 2);
        if (mapa[cf][cc].esTransitable) mapa[cf][cc].sueloDecor = 'alfombra';
      }
    }
  }

  return mapa;
}

export function generarNatural(
  rng: () => number,
  filas: number,
  columnas: number,
  _params: Record<string, number | string>,
): Celda[][] {
  const mapa = crearMapaVacio(filas, columnas);
  let muros: boolean[][] = [];
  for (let f = 0; f < filas; f++) {
    muros[f] = [];
    for (let c = 0; c < columnas; c++) {
      muros[f][c] = f === 0 || c === 0 || f === filas - 1 || c === columnas - 1 ? true : rng() > 0.45;
    }
  }

  for (let iter = 0; iter < 4; iter++) {
    const siguiente: boolean[][] = [];
    for (let f = 0; f < filas; f++) {
      siguiente[f] = [];
      for (let c = 0; c < columnas; c++) {
        let vecinosMuro = 0;
        for (let df = -1; df <= 1; df++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (df === 0 && dc === 0) continue;
            const nf = f + df;
            const nc = c + dc;
            if (nf < 0 || nc < 0 || nf >= filas || nc >= columnas || muros[nf][nc]) vecinosMuro++;
          }
        }
        siguiente[f][c] = f === 0 || c === 0 || f === filas - 1 || c === columnas - 1 ? true : vecinosMuro >= 5;
      }
    }
    muros = siguiente;
  }

  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      mapa[f][c].esTransitable = !muros[f][c];
    }
  }
  conectarTransitables(mapa);
  sellarComponentesAisladas(mapa);
  return mapa;
}

/** Dimensiones canónicas de la parcela exterior del housing. */
export const DIM_PARCELA = { filas: 50, columnas: 50 } as const;

/** Huella de la casa espejo tallada en la parcela exterior. */
export interface HuellaCasa {
  fila0: number;
  columna0: number;
  filas: number;
  columnas: number;
  /** Celda del muro sur, centro: la puerta que entra en la casa. */
  puerta: { fila: number; columna: number };
  /** Celda transitable justo delante de la puerta (nunca portal). */
  frente: { fila: number; columna: number };
}

/**
 * Huella centrada de la casa espejo sobre la parcela, con la puerta en el centro del
 * muro sur. Ambas orillas comparten la misma función para que generador y portales
 * calculen la misma puerta.
 */
export function huellaCasaEspejo(
  filas: number,
  columnas: number,
  casaFilas: number,
  casaColumnas: number,
): HuellaCasa {
  const cf = Math.max(3, Math.min(Math.floor(casaFilas) || 3, filas - 2));
  const cc = Math.max(3, Math.min(Math.floor(casaColumnas) || 3, columnas - 2));
  const fila0 = Math.floor((filas - cf) / 2);
  const columna0 = Math.floor((columnas - cc) / 2);
  const puerta = {
    fila: fila0 + cf - 1,
    columna: columna0 + Math.floor((cc - 1) / 2),
  };
  const frente = {
    fila: Math.min(filas - 1, puerta.fila + 1),
    columna: puerta.columna,
  };
  return { fila0, columna0, filas: cf, columnas: cc, puerta, frente };
}

function dentroDeHuella(
  fila: number,
  columna: number,
  huella: HuellaCasa,
  margen: number,
): boolean {
  return (
    fila >= huella.fila0 - margen &&
    fila < huella.fila0 + huella.filas + margen &&
    columna >= huella.columna0 - margen &&
    columna < huella.columna0 + huella.columnas + margen
  );
}

/**
 * Isla v2 de la parcela: 50×50, costa orgánica por radio estrellado con armónicos y
 * playa. La forma es estrellada respecto del centro, así que no puede partir la tierra
 * ni crear lagunas. Si `params.casaFilas/casaColumnas` llegan, talla la casa espejo.
 */
export function generarIslaV2(
  rng: () => number,
  filas: number,
  columnas: number,
  params: Record<string, number | string>,
): Celda[][] {
  const mapa = crearMapaVacio(filas, columnas);
  const centroF = (filas - 1) / 2;
  const centroC = (columnas - 1) / 2;
  const radioBase = Math.max(3, Math.min(filas, columnas) / 2 - 3);

  // Fases deterministas: la misma semilla produce la misma costa.
  const fases = [rng(), rng(), rng(), rng()].map((v) => v * Math.PI * 2);
  const armonico = (k: number, t: number) => (1 + Math.sin(k * t + fases[k - 1])) / 2;
  const ruido = (t: number) =>
    0.5 * armonico(1, t) + 0.28 * armonico(2, t) + 0.14 * armonico(3, t) + 0.08 * armonico(4, t);

  // Bioma costero: playas y acantilados en tramos continuos de ángulo.
  const fasesCosta = [rng(), rng()].map((v) => v * Math.PI * 2);
  const bioma = (t: number) =>
    0.6 * ((1 + Math.sin(2 * t + fasesCosta[0])) / 2) +
    0.4 * ((1 + Math.sin(5 * t + fasesCosta[1])) / 2);

  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      const celda = mapa[f][c];
      const df = f - centroF;
      const dc = c - centroC;
      const dist = Math.hypot(df, dc);
      const angulo = Math.atan2(df, dc);
      const radio = radioBase * (0.8 + 0.2 * ruido(angulo));
      const q = dist / radio;
      if (q > 1) {
        celda.tipoTerreno = 'agua';
        celda.esTransitable = false;
      } else if (bioma(angulo) < 0.44) {
        // Acantilado: roca no transitable en la banda exterior.
        if (q > 0.85) {
          celda.tipoTerreno = 'roca';
          celda.esTransitable = false;
        } else {
          celda.tipoTerreno = 'cesped';
          celda.esTransitable = true;
        }
      } else if (bioma(angulo) > 0.52) {
        // Playa: arena transitable en la orla.
        celda.tipoTerreno = q > 0.90 ? 'arena' : 'cesped';
        celda.esTransitable = true;
      } else {
        celda.tipoTerreno = 'cesped';
        celda.esTransitable = true;
      }
    }
  }

  // La playa es la arena conectada con el mar: las bolsas de arena tierra adentro
  // vuelven a césped. Así la orla puede tener varias celdas de ancho sin quedar suelta.
  const vistosPlaya = new Set<number>();
  const pilaPlaya: Array<[number, number]> = [];
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (mapa[f][c].tipoTerreno !== 'agua') continue;
      vistosPlaya.add(f * columnas + c);
      pilaPlaya.push([f, c]);
    }
  }
  while (pilaPlaya.length > 0) {
    const [f, c] = pilaPlaya.pop()!;
    for (const [nf, nc] of [
      [f - 1, c], [f + 1, c], [f, c - 1], [f, c + 1],
    ] as Array<[number, number]>) {
      if (nf < 0 || nc < 0 || nf >= filas || nc >= columnas) continue;
      const indice = nf * columnas + nc;
      if (vistosPlaya.has(indice) || mapa[nf][nc].tipoTerreno !== 'arena') continue;
      vistosPlaya.add(indice);
      pilaPlaya.push([nf, nc]);
    }
  }
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (mapa[f][c].tipoTerreno === 'arena' && !vistosPlaya.has(f * columnas + c)) {
        mapa[f][c].tipoTerreno = 'cesped';
      }
    }
  }

  const casaFilas = Math.floor(Number(params.casaFilas) || 0);
  const casaColumnas = Math.floor(Number(params.casaColumnas) || 0);
  const huella =
    casaFilas >= 3 && casaColumnas >= 3
      ? huellaCasaEspejo(filas, columnas, casaFilas, casaColumnas)
      : null;

  // Cruz de caminos anclada a la puerta de la casa (o al centro si no hay casa).
  const caminoC = huella ? huella.puerta.columna : Math.floor(columnas / 2);
  const caminoF = huella ? huella.fila0 + Math.floor(huella.filas / 2) : Math.floor(filas / 2);
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      const celda = mapa[f][c];
      if (!celda.esTransitable) continue;
      if (Math.abs(c - caminoC) > 1 && Math.abs(f - caminoF) > 1) continue;
      celda.tipoTerreno = 'camino';
    }
  }

  // Árboles: césped no transitable fuera de caminos, playa y claro de la casa.
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      const celda = mapa[f][c];
      if (celda.tipoTerreno !== 'cesped') continue;
      if (huella && dentroDeHuella(f, c, huella, 2)) continue;
      if (rng() < 0.08) celda.esTransitable = false;
    }
  }

  // Tallar la casa espejo: muros, tejado y puerta transitable.
  if (huella) {
    for (let f = huella.fila0; f < huella.fila0 + huella.filas; f++) {
      for (let c = huella.columna0; c < huella.columna0 + huella.columnas; c++) {
        const borde =
          f === huella.fila0 ||
          f === huella.fila0 + huella.filas - 1 ||
          c === huella.columna0 ||
          c === huella.columna0 + huella.columnas - 1;
        const celda = mapa[f][c];
        celda.fachada = borde ? 'muro' : 'tejado';
        celda.esTransitable = false;
        celda.tipoTerreno = 'tierra';
      }
    }
    const puerta = mapa[huella.puerta.fila][huella.puerta.columna];
    puerta.fachada = 'puerta';
    puerta.esTransitable = true;
    puerta.tipoTerreno = 'camino';
    const frente = mapa[huella.frente.fila][huella.frente.columna];
    frente.fachada = 'ninguna';
    frente.esTransitable = true;
    frente.tipoTerreno = 'camino';
  }

  conectarTransitables(mapa);
  sellarComponentesAisladas(mapa);
  return mapa;
}

/**
 * Isla de la parcela exterior: anillo de agua, césped interior, cruz de caminos de
 * tierra desde el centro y árboles dispersos. Determinista por semilla; garantiza una
 * única componente transitable para que ningún rincón quede aislado.
 */
export function generarIsla(
  rng: () => number,
  filas: number,
  columnas: number,
  params: Record<string, number | string>,
): Celda[][] {
  const mapa = crearMapaVacio(filas, columnas);
  const anillo = Math.max(1, Math.floor(Number(params.anilloAgua) || 2));
  const centroF = Math.floor(filas / 2);
  const centroC = Math.floor(columnas / 2);
  const fFin = filas - anillo - 1;
  const cFin = columnas - anillo - 1;

  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      const celda = mapa[f][c];
      const enAnillo = f < anillo || c < anillo || f > fFin || c > cFin;
      if (enAnillo) {
        celda.tipoTerreno = 'agua';
        celda.esTransitable = false;
      } else {
        celda.tipoTerreno = 'cesped';
        celda.esTransitable = true;
      }
    }
  }

  // Cruz de caminos de dos celdas de ancho desde el centro hasta el agua.
  for (let f = anillo; f <= fFin; f++) {
    for (let c = anillo; c <= cFin; c++) {
      const enCruz = Math.abs(f - centroF) <= 1 || Math.abs(c - centroC) <= 1;
      if (enCruz) mapa[f][c].tipoTerreno = 'camino';
    }
  }

  // Árboles: césped no transitable, fuera de caminos y del claro central.
  for (let f = anillo; f <= fFin; f++) {
    for (let c = anillo; c <= cFin; c++) {
      const celda = mapa[f][c];
      if (celda.tipoTerreno !== 'cesped') continue;
      const claroCentral = Math.abs(f - centroF) <= 2 && Math.abs(c - centroC) <= 2;
      if (claroCentral) continue;
      if (rng() < 0.08) celda.esTransitable = false;
    }
  }

  conectarTransitables(mapa);
  sellarComponentesAisladas(mapa);
  return mapa;
}

export const GENERADORES: Readonly<Record<string, Readonly<Record<number, GeneradorFn>>>> = {
  mazmorra: { 1: generarMazmorra },
  abierto: { 1: generarAbierto },
  planta: { 1: generarPlanta, 2: generarPlantaHabitaciones },
  natural: { 1: generarNatural },
  isla: { 1: generarIsla, 2: generarIslaV2 },
};

export function generarNodo(gen: GenSpec, filas: number, columnas: number): Celda[][] {
  const versiones = GENERADORES[gen.nombre];
  if (!versiones) {
    throw new Error(`Generador desconocido: ${gen.nombre}`);
  }
  const generador = versiones[gen.version];
  if (!generador) {
    throw new Error(`Versión no soportada para ${gen.nombre}: ${gen.version}`);
  }
  const rng = mulberry32(gen.seed);
  const salas: SalaBSP[] = [];
  const celdas = generador(rng, filas, columnas, gen.params, salas);
  // Un nodo puede pedir un interior limpio (p.ej. la casa: sin comida/burbujas/portales).
  // La isla de la parcela es siempre limpia (terreno, sin objetos de mazmorra).
  if (gen.params.sinAmbientales !== 1 && gen.nombre !== 'isla') {
    poblarObjetosAmbiente(celdas, rng);
    if (gen.nombre === 'mazmorra') poblarTesoros(celdas, salas, rng);
  }
  sellarBordeExterior(celdas);
  return celdas;
}

/**
 * Cierra el anillo exterior del nodo con muro (no hay celda más allá, así que
 * es indestructible). Las costuras reabren su celda en `abrirCostura`.
 */
export function sellarBordeExterior(celdas: Celda[][]): void {
  const filas = celdas.length;
  const columnas = filas > 0 ? celdas[0].length : 0;
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (f !== 0 && f !== filas - 1 && c !== 0 && c !== columnas - 1) continue;
      const celda = celdas[f][c];
      if (!celda) continue;
      if (f === 0) celda.muros.superior = true;
      if (f === filas - 1) celda.muros.inferior = true;
      if (c === 0) celda.muros.izquierdo = true;
      if (c === columnas - 1) celda.muros.derecho = true;
    }
  }
}
