import { Celda } from './Celda';
import { generarNodo, mulberry32, GENERADORES, dimensionesPlanta, huellaCasaEspejo } from './generadores';
import { generarLaberintoBSP } from './generation';
import { NUMERO_FILAS, NUMERO_COLUMNAS, ENEMIGOS_BASE } from './constants';
import type { GenSpec } from './mundo';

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

function mapasIguales(a: Celda[][], b: Celda[][]): boolean {
  if (a.length !== b.length) return false;
  for (let f = 0; f < a.length; f++) {
    if (a[f].length !== b[f].length) return false;
    for (let c = 0; c < a[f].length; c++) {
      const x = a[f][c];
      const y = b[f][c];
      if (x.esTransitable !== y.esTransitable) return false;
      if (
        x.muros.superior !== y.muros.superior ||
        x.muros.derecho !== y.muros.derecho ||
        x.muros.inferior !== y.muros.inferior ||
        x.muros.izquierdo !== y.muros.izquierdo
      ) {
        return false;
      }
    }
  }
  return true;
}

function filasDe(mapa: Celda[][]): number {
  return mapa.length;
}

/** Cuenta celdas transitables alcanzables desde la primera, abriendo paso solo por muros. */
function contarAlcanzables(mapa: Celda[][]): number {
  const filas = mapa.length;
  const columnas = filas > 0 ? mapa[0].length : 0;
  let inicio: { f: number; c: number } | null = null;
  for (let f = 0; f < filas && !inicio; f++) {
    for (let c = 0; c < columnas; c++) {
      if (mapa[f][c].esTransitable) {
        inicio = { f, c };
        break;
      }
    }
  }
  if (!inicio) return 0;
  const visto = new Set<string>();
  const pila = [inicio];
  while (pila.length) {
    const { f, c } = pila.pop()!;
    const clave = `${f},${c}`;
    if (visto.has(clave)) continue;
    visto.add(clave);
    const vecinos: Array<[number, number, keyof Celda['muros'], keyof Celda['muros']]> = [
      [f - 1, c, 'superior', 'inferior'],
      [f + 1, c, 'inferior', 'superior'],
      [f, c - 1, 'izquierdo', 'derecho'],
      [f, c + 1, 'derecho', 'izquierdo'],
    ];
    for (const [nf, nc, muroA, muroB] of vecinos) {
      if (nf < 0 || nc < 0 || nf >= filas || nc >= columnas) continue;
      if (!mapa[nf][nc].esTransitable) continue;
      if (mapa[f][c].muros[muroA] || mapa[nf][nc].muros[muroB]) continue;
      pila.push({ f: nf, c: nc });
    }
  }
  return visto.size;
}

function columnasDe(mapa: Celda[][]): number {
  return mapa.length > 0 ? mapa[0].length : 0;
}

function hayTransitable(mapa: Celda[][]): boolean {
  for (const fila of mapa) {
    for (const celda of fila) {
      if (celda.esTransitable) return true;
    }
  }
  return false;
}

function contarTransitables(mapa: Celda[][]): number {
  let n = 0;
  for (const fila of mapa) {
    for (const celda of fila) {
      if (celda.esTransitable) n++;
    }
  }
  return n;
}

const NOMBRES = ['mazmorra', 'abierto', 'planta', 'natural'] as const;

function main(): void {
  // mulberry32: determinista por seed
  const rngA = mulberry32(42);
  const rngB = mulberry32(42);
  let secuenciaIgual = true;
  for (let i = 0; i < 8; i++) {
    if (rngA() !== rngB()) secuenciaIgual = false;
  }
  assert(secuenciaIgual, 'mulberry32(42) repite la misma secuencia');

  const rngC = mulberry32(43);
  assert(mulberry32(42)() !== rngC(), 'mulberry32 con seeds distintas diverge');

  // Registrar las cuatro versiones v1
  for (const nombre of ['mazmorra', 'abierto', 'planta', 'natural']) {
    assert(
      typeof GENERADORES[nombre]?.[1] === 'function',
      `GENERADORES['${nombre}'][1] registrado`,
    );
  }

  // generarNodo: dimensiones respetadas
  const plantaA = generarNodo({ nombre: 'planta', version: 1, seed: 42, params: {} }, 30, 30);
  assert(filasDe(plantaA) === 30, 'generarNodo planta respeta filas');
  assert(columnasDe(plantaA) === 30, 'generarNodo planta respeta columnas');

  // Determismo: misma seed => deep-equal
  const plantaB = generarNodo({ nombre: 'planta', version: 1, seed: 42, params: {} }, 30, 30);
  assert(mapasIguales(plantaA, plantaB), 'generarNodo planta seed 42 es determinista');

  // Distinta seed => al menos una celda difiere
  const plantaC = generarNodo({ nombre: 'planta', version: 1, seed: 43, params: {} }, 30, 30);
  assert(!mapasIguales(plantaA, plantaC), 'generarNodo planta seed 43 difiere de seed 42');

  // Los cuatro generadores son deterministas
  for (const nombre of ['mazmorra', 'abierto', 'natural']) {
    const uno = generarNodo({ nombre, version: 1, seed: 7, params: {} }, 30, 30);
    const dos = generarNodo({ nombre, version: 1, seed: 7, params: {} }, 30, 30);
    assert(mapasIguales(uno, dos), `generarNodo ${nombre} seed 7 es determinista`);
  }

  // Sensibilidad a seed + no degeneración en cada generador
  for (const nombre of NOMBRES) {
    const seed42 = generarNodo({ nombre, version: 1, seed: 42, params: {} }, 30, 30);
    const seed43 = generarNodo({ nombre, version: 1, seed: 43, params: {} }, 30, 30);
    assert(
      !mapasIguales(seed42, seed43),
      `generarNodo ${nombre} seed 42 difiere de seed 43`,
    );
    assert(hayTransitable(seed42), `generarNodo ${nombre} produce celdas transitables`);
  }

  // Versión desconocida falla explícitamente
  let lanzo = false;
  try {
    generarNodo({ nombre: 'planta', version: 99, seed: 1, params: {} }, 5, 5);
  } catch {
    lanzo = true;
  }
  assert(lanzo, 'generarNodo con versión desconocida lanza error');

  // Nombre de generador desconocido falla explícitamente
  let lanzoNombre = false;
  try {
    generarNodo({ nombre: 'generador-inexistente', version: 1, seed: 1, params: {} }, 5, 5);
  } catch {
    lanzoNombre = true;
  }
  assert(lanzoNombre, 'generarNodo con nombre de generador desconocido lanza error');

  // BSP sembrado: mismo seed => mismo mapa; distinto seed => difiere
  const crearMapa = (): Celda[][] => {
    const m: Celda[][] = [];
    for (let f = 0; f < 30; f++) {
      m[f] = [];
      for (let c = 0; c < 30; c++) m[f][c] = new Celda(f, c);
    }
    return m;
  };
  const bspA = crearMapa();
  generarLaberintoBSP(bspA, mulberry32(123));
  const bspB = crearMapa();
  generarLaberintoBSP(bspB, mulberry32(123));
  assert(mapasIguales(bspA, bspB), 'generarLaberintoBSP con mismo seed es determinista');

  const bspC = crearMapa();
  generarLaberintoBSP(bspC, mulberry32(124));
  assert(!mapasIguales(bspA, bspC), 'generarLaberintoBSP con distinto seed difiere');

  // --- Escenario 80x80 (ronda 20261025a-escenario-amplio) ---
  assert(
    NUMERO_FILAS === 80 && NUMERO_COLUMNAS === 80,
    'escenario base del juego ampliado a 80x80',
  );
  assert(ENEMIGOS_BASE === 70, 'densidad base de enemigos reescalada a 80x80 (70)');

  for (const nombre of ['mazmorra', 'abierto', 'natural']) {
    const gen80 = { nombre, version: 1, seed: 20261025, params: {} };
    const nodo80 = generarNodo(gen80, 80, 80);
    assert(
      filasDe(nodo80) === 80 && columnasDe(nodo80) === 80,
      `generarNodo ${nombre} respeta 80x80`,
    );
    const nodo80b = generarNodo(gen80, 80, 80);
    assert(mapasIguales(nodo80, nodo80b), `generarNodo ${nombre} 80x80 es determinista`);
    const transitables80 = contarTransitables(nodo80);
    assert(transitables80 > 0, `generarNodo ${nombre} 80x80 produce celdas transitables`);
    assert(
      contarAlcanzables(nodo80) === transitables80,
      `generarNodo ${nombre} 80x80 deja todas las celdas transitables conectadas`,
    );
  }

  // --- M2: plano de casa (planta v2) ---
  const dims = dimensionesPlanta({ habitacionesX: 3, habitacionesY: 2 });
  assert(
    dims.filas === 9 && dims.columnas === 16,
    'dimensionesPlanta: 3x2 habitaciones -> 9x16 (contenida)',
  );

  const genCasa = { nombre: 'planta', version: 2, seed: 42, params: { habitacionesX: 3, habitacionesY: 2 } };
  const casaA = generarNodo(genCasa, dims.filas, dims.columnas);
  assert(casaA.length === 9 && casaA[0].length === 16, 'planta v2 respeta las dimensiones contenidas');

  let perimetroCerrado = true;
  for (let c = 0; c < 16; c++) if (casaA[0][c].esTransitable || casaA[8][c].esTransitable) perimetroCerrado = false;
  for (let f = 0; f < 9; f++) if (casaA[f][0].esTransitable || casaA[f][15].esTransitable) perimetroCerrado = false;
  assert(perimetroCerrado, 'planta v2 tiene perímetro exterior cerrado (sin exteriores)');

  let interiores = 0;
  for (let f = 0; f < 9; f++) {
    for (let c = 0; c < 16; c++) if (casaA[f][c].esTransitable) interiores++;
  }
  assert(
    interiores >= 24,
    'planta v2 tiene varias habitaciones (una retícula de huecos, no un pasillo)',
  );
  assert(
    contarAlcanzables(casaA) === interiores,
    'planta v2: todas las habitaciones están conectadas por puertas (alcanzables)',
  );

  const casaB = generarNodo(genCasa, dims.filas, dims.columnas);
  assert(mapasIguales(casaA, casaB), 'planta v2 es determinista para la misma seed');
  const casaC = generarNodo({ ...genCasa, seed: 7 }, dims.filas, dims.columnas);
  assert(!mapasIguales(casaA, casaC), 'planta v2 con distinta seed difiere (posición de puertas)');

  const casaSinAmb = generarNodo(
    { ...genCasa, params: { habitacionesX: 3, habitacionesY: 2, sinAmbientales: 1 } },
    dims.filas,
    dims.columnas,
  );
  let tieneAmbiental = false;
  for (let f = 0; f < 9; f++) {
    for (let c = 0; c < 16; c++) {
      const cel = casaSinAmb[f][c];
      if (cel.alimento || cel.burbuja || cel.tienePico || cel.esPortal) tieneAmbiental = true;
    }
  }
  assert(
    !tieneAmbiental,
    'planta v2 con sinAmbientales no genera comida/burbujas/picos/portales clásicos',
  );

  // Suelo decorativo por habitación + mobiliario
  let conSuelo = 0;
  let sinSuelo = 0;
  let muebles = 0;
  let muebleNoTransitable = true;
  for (let f = 0; f < 9; f++) {
    for (let c = 0; c < 16; c++) {
      const cel = casaSinAmb[f][c];
      if (cel.esTransitable) {
        if (cel.sueloDecor) conSuelo++;
        else sinSuelo++;
      }
      if (cel.mueble) {
        muebles++;
        if (cel.esTransitable) muebleNoTransitable = false;
      }
    }
  }
  assert(
    conSuelo >= 24 && sinSuelo === 0,
    'planta v2 asigna suelo decorativo (madera/baldosa/alfombra) a todas las celdas transitables',
  );
  assert(muebles >= 4, 'planta v2 coloca mobiliario en la casa');
  assert(muebleNoTransitable, 'las celdas con mueble no son transitables');
  assert(
    contarAlcanzables(casaSinAmb) === conSuelo,
    'planta v2: el mobiliario no rompe la conectividad de las habitaciones',
  );

  // --- Isla: parcela exterior del housing ---
  const genIsla: GenSpec = { nombre: 'isla', version: 1, seed: 42, params: {} };
  const isla = generarNodo(genIsla, 25, 25);
  const islaIgual = generarNodo(genIsla, 25, 25);

  let bordeAgua = true;
  for (let i = 0; i < 25; i++) {
    if (isla[0][i].tipoTerreno !== 'agua' || isla[24][i].tipoTerreno !== 'agua') bordeAgua = false;
    if (isla[i][0].tipoTerreno !== 'agua' || isla[i][24].tipoTerreno !== 'agua') bordeAgua = false;
  }
  assert(bordeAgua, 'isla: el borde completo es agua');

  let aguaTransitable = false;
  let agua = 0;
  let cesped = 0;
  let camino = 0;
  let arboles = 0;
  let ambientales = 0;
  for (const fila of isla) {
    for (const cel of fila) {
      if (cel.tipoTerreno === 'agua') {
        agua++;
        if (cel.esTransitable) aguaTransitable = true;
      }
      if (cel.tipoTerreno === 'cesped') cesped++;
      if (cel.tipoTerreno === 'camino') camino++;
      if (cel.tipoTerreno === 'cesped' && !cel.esTransitable) arboles++;
      if (cel.alimento || cel.burbuja || cel.cofre || cel.esSalida) ambientales++;
    }
  }
  assert(!aguaTransitable, 'isla: el agua nunca es transitable');
  assert(agua > 150, `isla: anillo de agua amplio (${agua} celdas)`);
  assert(cesped > 200, `isla: césped suficiente (${cesped} celdas)`);
  assert(camino > 20, `isla: caminos de tierra presentes (${camino} celdas)`);
  assert(arboles > 10, `isla: árboles presentes (${arboles} celdas)`);
  assert(ambientales === 0, 'isla: sin comida, burbujas, cofres ni salida');

  let determinista = true;
  for (let f = 0; f < 25 && determinista; f++) {
    for (let c = 0; c < 25; c++) {
      const a = isla[f][c];
      const b = islaIgual[f][c];
      if (a.tipoTerreno !== b.tipoTerreno || a.esTransitable !== b.esTransitable) {
        determinista = false;
        break;
      }
    }
  }
  assert(determinista, 'isla: misma semilla ⇒ misma isla');

  const alcanzables = new Set<string>();
  const pila: Array<[number, number]> = [];
  for (let f = 0; f < 25 && pila.length === 0; f++) {
    for (let c = 0; c < 25; c++) {
      if (isla[f][c].esTransitable) { pila.push([f, c]); break; }
    }
  }
  while (pila.length) {
    const [f, c] = pila.pop()!;
    const clave = `${f},${c}`;
    if (alcanzables.has(clave)) continue;
    alcanzables.add(clave);
    for (const [df, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
      const nf = f + df;
      const nc = c + dc;
      if (nf < 0 || nc < 0 || nf >= 25 || nc >= 25) continue;
      if (isla[nf][nc].esTransitable) pila.push([nf, nc]);
    }
  }
  let transitables = 0;
  for (const fila of isla) for (const cel of fila) if (cel.esTransitable) transitables++;
  assert(alcanzables.size === transitables, 'isla: una sola componente transitable (sin bolsas)');

  // --- Isla v2: parcela ampliada con costa irregular y casa espejo ---
  const genIsla2: GenSpec = {
    nombre: 'isla',
    version: 2,
    seed: 7,
    params: { casaFilas: 9, casaColumnas: 16 },
  };
  const isla2 = generarNodo(genIsla2, 50, 50);
  const isla2Igual = generarNodo(genIsla2, 50, 50);

  let bordeAgua2 = true;
  for (let i = 0; i < 50; i++) {
    if (isla2[0][i].tipoTerreno !== 'agua' || isla2[49][i].tipoTerreno !== 'agua') bordeAgua2 = false;
    if (isla2[i][0].tipoTerreno !== 'agua' || isla2[i][49].tipoTerreno !== 'agua') bordeAgua2 = false;
  }
  assert(bordeAgua2, 'isla v2: el borde completo es agua');

  const h2 = huellaCasaEspejo(50, 50, 9, 16);
  assert(h2.filas === 9 && h2.columnas === 16, 'huella: conserva las dimensiones de la casa');
  assert(isla2[h2.puerta.fila][h2.puerta.columna].fachada === 'puerta', 'huella: la puerta está tallada');
  assert(isla2[h2.puerta.fila][h2.puerta.columna].esTransitable, 'huella: la puerta se pisa');
  assert(isla2[h2.fila0][h2.columna0].fachada === 'muro', 'huella: la esquina es muro');
  assert(isla2[h2.fila0 + 1][h2.columna0 + 1].fachada === 'tejado', 'huella: dentro hay tejado');
  assert(!isla2[h2.fila0 + 1][h2.columna0 + 1].esTransitable, 'huella: el tejado no se pisa');
  assert(isla2[h2.frente.fila][h2.frente.columna].esTransitable, 'huella: el frente es transitable');
  assert(isla2[h2.frente.fila][h2.frente.columna].fachada === 'ninguna', 'huella: el frente no es fachada');

  let agua2 = 0;
  let arena2 = 0;
  let cesped2 = 0;
  let camino2 = 0;
  let arboles2 = 0;
  let transitables2 = 0;
  for (const fila of isla2) {
    for (const cel of fila) {
      if (cel.esTransitable) transitables2++;
      if (cel.tipoTerreno === 'agua') agua2++;
      if (cel.tipoTerreno === 'arena') arena2++;
      if (cel.tipoTerreno === 'cesped') cesped2++;
      if (cel.tipoTerreno === 'camino') camino2++;
      if (cel.tipoTerreno === 'cesped' && !cel.esTransitable) arboles2++;
    }
  }
  assert(agua2 > 500, `isla v2: mar amplio (${agua2} celdas de agua)`);
  assert(arena2 > 25, `isla v2: playa presente (${arena2} celdas de arena)`);
  assert(cesped2 > 700, `isla v2: césped amplio (${cesped2} celdas)`);
  assert(camino2 > 60, `isla v2: caminos presentes (${camino2} celdas)`);
  assert(arboles2 > 40, `isla v2: árboles presentes (${arboles2} celdas)`);

  const playaAlcanzable = new Set<number>();
  const pilaPlaya: Array<[number, number]> = [];
  for (let f = 0; f < 50; f++) {
    for (let c = 0; c < 50; c++) {
      if (isla2[f][c].tipoTerreno === 'agua') {
        playaAlcanzable.add(f * 50 + c);
        pilaPlaya.push([f, c]);
      }
    }
  }
  while (pilaPlaya.length > 0) {
    const [f, c] = pilaPlaya.pop()!;
    for (const [nf, nc] of [
      [f - 1, c], [f + 1, c], [f, c - 1], [f, c + 1],
    ] as Array<[number, number]>) {
      if (nf < 0 || nc < 0 || nf >= 50 || nc >= 50) continue;
      const indice = nf * 50 + nc;
      if (playaAlcanzable.has(indice) || isla2[nf][nc].tipoTerreno !== 'arena') continue;
      playaAlcanzable.add(indice);
      pilaPlaya.push([nf, nc]);
    }
  }
  let arenaAislada = 0;
  for (let f = 0; f < 50; f++) {
    for (let c = 0; c < 50; c++) {
      if (isla2[f][c].tipoTerreno === 'arena' && !playaAlcanzable.has(f * 50 + c)) arenaAislada++;
    }
  }
  assert(arenaAislada === 0, 'isla v2: la playa está conectada al mar (sin arena tierra adentro)');

  assert(
    contarAlcanzables(isla2) === transitables2,
    'isla v2: una sola componente transitable (sin bolsas)',
  );

  let determinista2 = true;
  for (let f = 0; f < 50 && determinista2; f++) {
    for (let c = 0; c < 50; c++) {
      const a = isla2[f][c];
      const b = isla2Igual[f][c];
      if (a.tipoTerreno !== b.tipoTerreno || a.esTransitable !== b.esTransitable || a.fachada !== b.fachada) {
        determinista2 = false;
        break;
      }
    }
  }
  assert(determinista2, 'isla v2: misma semilla ⇒ misma isla');

  let costaMin = 50;
  let costaMax = 0;
  for (let f = 15; f < 35; f++) {
    let borde = -1;
    for (let c = 0; c < 50; c++) {
      if (isla2[f][c].tipoTerreno !== 'agua') { borde = c; break; }
    }
    if (borde < 0) continue;
    if (borde < costaMin) costaMin = borde;
    if (borde > costaMax) costaMax = borde;
  }
  assert(
    costaMax - costaMin >= 3,
    `isla v2: la costa es irregular (borde izquierdo entre ${costaMin} y ${costaMax})`,
  );

  const genIslaV1: GenSpec = { nombre: 'isla', version: 1, seed: 7, params: {} };
  assert(
    generarNodo(genIslaV1, 25, 25)[0][0].tipoTerreno === 'agua',
    'isla v1 sigue disponible y sin cambios',
  );

  // --- Costa variada: tramos de playa y de acantilado ---
  const BINS = 36;
  const marcasPlaya = new Array<boolean>(BINS).fill(false);
  const marcasRoca = new Array<boolean>(BINS).fill(false);
  let roca = 0;
  let rocaTransitable = 0;
  for (let f = 0; f < 50; f++) {
    for (let c = 0; c < 50; c++) {
      const cel = isla2[f][c];
      if (cel.tipoTerreno === 'roca') {
        roca++;
        if (cel.esTransitable) rocaTransitable++;
      }
      if (cel.tipoTerreno !== 'arena' && cel.tipoTerreno !== 'roca') continue;
      const tocaAgua =
        isla2[f - 1]?.[c]?.tipoTerreno === 'agua' ||
        isla2[f + 1]?.[c]?.tipoTerreno === 'agua' ||
        isla2[f][c - 1]?.tipoTerreno === 'agua' ||
        isla2[f][c + 1]?.tipoTerreno === 'agua';
      if (!tocaAgua) continue;
      const angulo = Math.atan2(f - 24.5, c - 24.5);
      const bin = Math.floor(((angulo + Math.PI) / (2 * Math.PI)) * BINS) % BINS;
      if (cel.tipoTerreno === 'arena') marcasPlaya[bin] = true;
      else marcasRoca[bin] = true;
    }
  }
  const rachas = (marcas: boolean[]): number => {
    if (marcas.every(Boolean)) return 1;
    let total = 0;
    for (let i = 0; i < marcas.length; i++) {
      if (marcas[i] && !marcas[(i - 1 + marcas.length) % marcas.length]) total++;
    }
    return total;
  };
  assert(roca > 60, `isla v2: acantilados presentes (${roca} celdas de roca)`);
  assert(rocaTransitable === 0, 'isla v2: la roca nunca es transitable');
  assert(
    rachas(marcasPlaya) >= 2,
    `isla v2: al menos dos tramos de playa (${rachas(marcasPlaya)})`,
  );
  assert(
    rachas(marcasRoca) >= 2,
    `isla v2: al menos dos tramos de acantilado (${rachas(marcasRoca)})`,
  );

  console.log(`${ok}/${total} ok`);
}

main();
