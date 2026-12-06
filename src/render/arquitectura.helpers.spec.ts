import { construirArquitectura, detectarArquitectura } from './arquitectura';
import { Celda } from '../world/Celda';
import { esCeldaMuro } from './escenaNodo';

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

function mapa(filas: number, columnas: number, esMuro: (f: number, c: number) => boolean): Celda[][] {
  const m: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    const fila: Celda[] = [];
    for (let c = 0; c < columnas; c++) {
      const celda = new Celda(f, c);
      celda.esTransitable = !esMuro(f, c);
      fila.push(celda);
    }
    m.push(fila);
  }
  return m;
}

const incluirDe = (m: Celda[][]) => (f: number, c: number) => {
  const celda = m[f]?.[c];
  return !!celda && !esCeldaMuro(celda);
};

function main(): void {
  // Pasillo de una celda de ancho: muros en las columnas 0 y 2.
  const pasillo = mapa(20, 3, (_f, c) => c === 0 || c === 2);
  const incluir = incluirDe(pasillo);
  const arq = detectarArquitectura(pasillo, 20, 3, incluir, 42);
  const arq2 = detectarArquitectura(pasillo, 20, 3, incluir, 42);
  assert(JSON.stringify(arq) === JSON.stringify(arq2), 'la arquitectura es determinista');

  for (const a of arq.arcos) {
    assert(a.orientacion === 'ns' || a.orientacion === 'eo', 'los arcos tienen orientación válida');
  }

  for (const p of arq.pilares) {
    const muros = [
      !incluir(p.fila - 1, p.columna - 1),
      !incluir(p.fila - 1, p.columna),
      !incluir(p.fila, p.columna - 1),
      !incluir(p.fila, p.columna),
    ].filter(Boolean).length;
    assert(muros === 2, 'un pilar solo nace en una esquina de dos muros');
  }

  const ancho = 12;
  const sala = mapa(ancho, ancho, (f, c) => f === 0 || c === 0 || f === ancho - 1 || c === ancho - 1);
  const arqSala = detectarArquitectura(sala, ancho, ancho, incluirDe(sala), 7);
  assert(arqSala.pilares.length > 0, 'una sala amurallada genera pilares');
  assert(arqSala.antorchas.length > 0, 'una sala amurallada genera antorchas');
  for (const a of arqSala.antorchas) {
    assert(a.x >= 0 && a.x <= ancho && a.z >= 0 && a.z <= ancho, 'la antorcha cae dentro del nodo');
  }

  const sinMuros = mapa(6, 6, () => false);
  const vacia = detectarArquitectura(sinMuros, 6, 6, incluirDe(sinMuros), 3);
  assert(vacia.arcos.length === 0 && vacia.antorchas.length === 0, 'sin muros interiores no hay arcos ni antorchas');

  const malla = construirArquitectura(arqSala, ancho, ancho);
  assert(malla.solidos !== null, 'la arquitectura genera malla sólida');
  assert(malla.solidos!.getAttribute('position').count % 3 === 0, 'la malla sólida es de triángulos');
  assert(malla.celdasSolidos.length === malla.solidos!.getAttribute('position').count, 'hay una celda por vértice');
  assert(malla.luces.length === arqSala.antorchas.length, 'cada antorcha aporta una posición de luz');

  const vaciaMalla = construirArquitectura({ pilares: [], arcos: [], antorchas: [] }, ancho, ancho);
  assert(vaciaMalla.solidos === null && vaciaMalla.brillos === null, 'sin arquitectura no hay malla');

  console.log(`${ok}/${total} ok`);
}

main();
