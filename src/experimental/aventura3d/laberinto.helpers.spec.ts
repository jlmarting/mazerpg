import { Celda } from '../../world/Celda';
import {
  asignarZonas,
  bfsDistancias,
  contarPasillos,
  esTransitable,
  generarLaberinto,
  type Laberinto,
} from './laberinto';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) throw new Error(`FALLO: ${mensaje}`);
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function celdasVacias(filas: number, columnas: number): Celda[][] {
  const mapa: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    mapa[f] = [];
    for (let c = 0; c < columnas; c++) mapa[f][c] = new Celda(f, c);
  }
  return mapa;
}

function main(): void {
  const lab: Laberinto = generarLaberinto({ semilla: 1234 });

  assert(lab.filas === 15 && lab.columnas === 15, 'tamaño por defecto 15×15');
  assert(esTransitable(lab, lab.entrada.fila, lab.entrada.columna), 'la entrada es transitable');
  assert(esTransitable(lab, lab.salida.fila, lab.salida.columna), 'la salida es transitable');
  assert(lab.entrada.fila === 1 && lab.entrada.columna === 0, 'entrada en el borde oeste');
  assert(lab.salida.fila === 14 || lab.salida.columna === 14, 'salida en el borde');

  const { transitables, pasillos } = contarPasillos(lab);
  assert(pasillos === transitables - 1, 'el laberinto es un árbol (sin ciclos)');

  const d = bfsDistancias(lab, lab.entrada);
  assert(d[lab.salida.fila][lab.salida.columna] === lab.distancia, 'la distancia publicada es la BFS real');
  assert(lab.distancia >= Math.floor(0.6 * 14), 'la salida está lejos de la entrada');

  const igual = generarLaberinto({ semilla: 1234 });
  assert(
    igual.salida.fila === lab.salida.fila && igual.salida.columna === lab.salida.columna,
    'misma semilla → misma salida',
  );
  assert(igual.zonas[3][3] === lab.zonas[3][3], 'misma semilla → mismas zonas');

  const otra = generarLaberinto({ semilla: 99 });
  assert(
    otra.salida.fila !== lab.salida.fila || otra.salida.columna !== lab.salida.columna,
    'semilla distinta → salida distinta',
  );

  let todasConZona = true;
  const vistas = new Set<number>();
  for (let f = 0; f < lab.filas; f++) {
    for (let c = 0; c < lab.columnas; c++) {
      const z = lab.zonas[f][c];
      if (![0, 1, 2, 3].includes(z)) todasConZona = false;
      vistas.add(z);
    }
  }
  assert(todasConZona, 'toda celda tiene zona 0..3');
  assert(vistas.size === 4, 'las cuatro zonas aparecen en un 15×15');

  const manual = celdasVacias(5, 5);
  const zonas = asignarZonas(manual, 7);
  assert(zonas.length === 5 && zonas[0].length === 5, 'asignarZonas respeta las dimensiones');
  assert(zonas.flat().every((z) => z >= 0 && z <= 3), 'asignarZonas solo emite ZonaId');

  const impar = generarLaberinto({ filas: 18, columnas: 18, semilla: 5 });
  assert(impar.filas % 2 === 1 && impar.columnas % 2 === 1, 'dimensiones pares se ajustan a impares');

  // Conectividad total y criterio de salida sobre varias semillas
  for (const semilla of [1, 2, 3, 2026, 9999]) {
    const l = generarLaberinto({ semilla });
    const dd = bfsDistancias(l, l.entrada);
    let todas = true;
    for (let f = 0; f < l.filas; f++) {
      for (let c = 0; c < l.columnas; c++) {
        if (l.celdas[f][c].esTransitable && dd[f][c] < 0) todas = false;
      }
    }
    assert(todas, `semilla ${semilla}: todas las celdas transitables son alcanzables`);
    assert(l.umbral === Math.floor(0.6 * (l.diametro ?? 0)), `semilla ${semilla}: umbral = 60 % del diámetro`);
    assert(l.distancia >= (l.umbral ?? 0), `semilla ${semilla}: la salida supera el umbral`);
    assert(l.degradado === false, `semilla ${semilla}: sin degradado`);
  }

  console.log(`${ok}/${total} ok`);
}

main();
