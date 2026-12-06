import { esCeldaMuro, construirMuros, ALTO_MURO } from './escenaNodo';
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

  const esPiso = (m: Celda[][]) => (f: number, c: number) => !!m[f]?.[c] && !esCeldaMuro(m[f][c]);

  // Un muro rodeado de suelo: 4 lados + 1 tapa.
  const mapa = mapaDe(3, 3, [{ f: 1, c: 1, celda: muro() }]);
  const malla = construirMuros(mapa, 3, 3, ALTO_MURO, esPiso(mapa));
  assert(malla.cajas === 1, 'una celda de muro');
  assert(malla.lados.indices.length === 4 * 6, '4 lados = 4 caras');
  assert(malla.tapas.indices.length === 1 * 6, 'una tapa por celda de muro');
  assert(malla.lados.celdas.length === 16, '4 vértices por lado');
  assert(malla.lados.celdas[0] === 4, 'la celda del muro es fila*columnas+columna');

  // Dos muros pegados: la cara compartida no se dibuja.
  const pegados = mapaDe(2, 2, [
    { f: 0, c: 0, celda: muro() },
    { f: 0, c: 1, celda: muro() },
  ]);
  const mallaPegados = construirMuros(pegados, 2, 2, ALTO_MURO, esPiso(pegados));
  assert(mallaPegados.cajas === 2, 'dos muros pegados');
  assert(mallaPegados.lados.indices.length === 2 * 6, 'cada muro expone solo su cara de suelo (la compartida no)');

  // Muro sin suelo alrededor: sin lados, pero con tapa.
  const aislado = construirMuros(mapaDe(2, 2, [{ f: 1, c: 1, celda: muro() }]), 2, 2, ALTO_MURO, () => false);
  assert(aislado.lados.indices.length === 0, 'sin suelo vecino no hay lados');
  assert(aislado.tapas.indices.length === 6, 'la tapa se mantiene');

  let normalesUnitarias = true;
  for (const parte of [malla.lados, malla.tapas]) {
    for (let i = 0; i < parte.normales.length; i += 3) {
      const n = Math.hypot(parte.normales[i], parte.normales[i + 1], parte.normales[i + 2]);
      if (Math.abs(n - 1) > 1e-6) normalesUnitarias = false;
    }
  }
  assert(normalesUnitarias, 'todas las normales son unitarias');

  // UVs alineadas al mundo: la celda (1,1) empieza en u=0,5.
  const uv = malla.tapas.uvs[0];
  assert(Math.abs(uv - 0.5) < 1e-9, 'la tapa de la celda (1,1) arranca en u=0,5');

  const vacia = construirMuros(mapaDe(2, 2), 2, 2, ALTO_MURO, () => true);
  assert(vacia.cajas === 0 && vacia.lados.indices.length === 0 && vacia.tapas.indices.length === 0, 'sin muros → malla vacía');

  console.log(`${ok}/${total} ok`);
}

main();
