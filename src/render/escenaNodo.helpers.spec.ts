import { esCeldaMuro, construirMuros, opacidadNiebla, ALTO_MURO } from './escenaNodo';
import { Celda } from '../world/Celda';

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

function muro(): Celda {
  const c = new Celda(0, 0);
  c.esTransitable = false;
  return c;
}

function suelo(): Celda {
  const c = new Celda(0, 0);
  c.esTransitable = true;
  return c;
}

function mapaDe(columnas: number, filas: number, especiales: Array<{ f: number; c: number; celda: Celda }> = []): Celda[][] {
  const mapa: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    const fila: Celda[] = [];
    for (let c = 0; c < columnas; c++) {
      const celda = suelo();
      celda.fila = f;
      celda.columna = c;
      fila.push(celda);
    }
    mapa.push(fila);
  }
  for (const e of especiales) mapa[e.f][e.c] = e.celda;
  return mapa;
}

function main(): void {
  assert(esCeldaMuro(suelo()) === false, 'una celda transitable no es muro');
  assert(esCeldaMuro(muro()) === true, 'una celda no transitable es muro');

  const agua = muro();
  agua.tipoTerreno = 'agua';
  assert(esCeldaMuro(agua) === false, 'el agua no se extruye como muro');

  const cofre = muro();
  cofre.cofre = 'hierro';
  assert(esCeldaMuro(cofre) === false, 'un cofre no se extruye como muro');

  const mueble = muro();
  mueble.mueble = 'mesa';
  assert(esCeldaMuro(mueble) === false, 'un mueble no se extruye como muro');

  const fachada = muro();
  fachada.fachada = 'muro';
  assert(esCeldaMuro(fachada) === false, 'la fachada de la casa no se extruye como muro de mazmorra');

  const mapa = mapaDe(3, 3, [
    { f: 0, c: 0, celda: muro() },
    { f: 2, c: 2, celda: muro() },
  ]);
  const malla = construirMuros(mapa, 3, 3, ALTO_MURO);
  assert(malla.cajas === 2, 'dos celdas de muro → dos cajas');
  assert(malla.posiciones.length === 2 * 5 * 4 * 3, 'cada caja aporta 5 caras × 4 vértices');
  assert(malla.indices.length === 2 * 5 * 6, 'cada caja aporta 5 caras × 2 triángulos');
  assert(malla.celdas.length === 20 * 2, 'hay un índice de celda por vértice');
  assert(malla.celdas[0] === 0 && malla.celdas[20] === 8, 'las celdas se indexan fila*columnas+columna');

  let normalesUnitarias = true;
  for (let i = 0; i < malla.normales.length; i += 3) {
    const n = Math.hypot(malla.normales[i], malla.normales[i + 1], malla.normales[i + 2]);
    if (Math.abs(n - 1) > 1e-6) normalesUnitarias = false;
  }
  assert(normalesUnitarias, 'todas las normales son unitarias');

  const vacia = construirMuros(mapaDe(2, 2), 2, 2);
  assert(vacia.cajas === 0 && vacia.posiciones.length === 0, 'sin muros → malla vacía');

  const celda = suelo();
  assert(opacidadNiebla(celda, 1000, 1000, 'dungeon') === 1, 'celda nunca vista → niebla total');
  celda.ultimoAvistamiento = 1000;
  assert(opacidadNiebla(celda, 1020, 1000, 'dungeon') === 0, 'vista hace <50 ms → sin niebla');
  assert(opacidadNiebla(celda, 1500, 1000, 'dungeon') === 0.5, 'a mitad del desvanecimiento → 50 %');
  assert(opacidadNiebla(celda, 3000, 1000, 'dungeon') === 1, 'pasado el desvanecimiento → niebla total');
  assert(opacidadNiebla(celda, 1500, 1000, 'exterior') === 0, 'el exterior no tiene niebla');

  console.log(`${ok}/${total} ok`);
}

main();
