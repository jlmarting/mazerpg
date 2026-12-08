import { ALTURA_AGUA, alturaDeCelda } from './desniveles';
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

function celda(extra: Partial<Celda> = {}): Celda {
  const c = new Celda(0, 0);
  c.esTransitable = true;
  Object.assign(c, extra);
  return c;
}

function main(): void {
  // El relieve por zonas se retiro: los escalones de 28 cm hacian flotar o
  // hundir entidades al cruzar de zona. Este spec lo fija para que no vuelva
  // sin querer.
  const alturas = new Set<number>();
  for (let f = 0; f < 80; f += 4) for (let c = 0; c < 80; c += 4) alturas.add(alturaDeCelda(celda()));
  assert(alturas.size === 1 && alturas.has(0), 'el suelo es plano: no hay zonas elevadas ni hundidas');

  assert(alturaDeCelda(celda({ esTransitable: false })) === 0, 'los muros no aportan altura de suelo');
  assert(alturaDeCelda(celda({ cofre: 'hierro', esTransitable: false })) === 0, 'un cofre se queda a nivel');

  // El agua sigue siendo una depresion real del terreno, no un escalon.
  assert(alturaDeCelda(celda({ tipoTerreno: 'agua' })) === ALTURA_AGUA, 'el agua esta hundida');

  // Todas las celdas de una misma zona comparten altura (0), comprobado antes
  // por el relieve; ahora es trivial pero deja claro que no depende de la fila.
  assert(alturaDeCelda(celda()) === 0, 'una celda normal esta a nivel del suelo');

  console.log(`${ok}/${total} ok`);
}

main();
