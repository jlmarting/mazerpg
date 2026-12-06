import { ALTURA_AGUA, ALTURAS_ZONA, alturaDeCelda, alturaDeZona } from './desniveles';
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
  const a = alturaDeZona(0, 0, 7);
  const b = alturaDeZona(0, 0, 7);
  assert(a === b, 'la altura de zona es determinista');
  assert((ALTURAS_ZONA as ReadonlyArray<number>).includes(a), 'la altura sale del catálogo');

  // Una zona de 12 celdas comparte altura.
  assert(alturaDeZona(3, 3, 7) === alturaDeZona(11, 11, 7), 'la zona completa comparte altura');
  assert(alturaDeZona(3, 3, 99) === alturaDeZona(3, 3, 99), 'la semilla no rompe el determinismo');

  assert(alturaDeCelda(celda({ tipoTerreno: 'agua' }), 0, 0, 1) === ALTURA_AGUA, 'el agua está hundida');
  assert(alturaDeCelda(celda({ esTransitable: false }), 0, 0, 1) === 0, 'los muros no aportan altura de suelo');
  assert(alturaDeCelda(celda({ cofre: 'hierro', esTransitable: false }), 0, 0, 1) === 0, 'un cofre se queda a nivel');

  let hayNivel = false;
  let hayHundido = false;
  for (let f = 0; f < 80; f += 12) {
    for (let c = 0; c < 80; c += 12) {
      const h = alturaDeZona(f, c, 42);
      if (h > 0) hayNivel = true;
      if (h < 0) hayHundido = true;
    }
  }
  assert(hayNivel, 'el mundo genera zonas elevadas');
  assert(hayHundido, 'el mundo genera zonas hundidas');

  const alturas = new Set<number>();
  for (let f = 0; f < 80; f += 4) for (let c = 0; c < 80; c += 4) alturas.add(alturaDeZona(f, c, 3));
  assert(alturas.size >= 2, 'el nodo no es plano: conviven varios niveles');

  console.log(`${ok}/${total} ok`);
}

main();
