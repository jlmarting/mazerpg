import { nodosParaMundoCompacto } from './mundoCompacto';
import type { NodoMundo } from './mundo';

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

function nodo(id: string, tipo: NodoMundo['tipo']): NodoMundo {
  return { id, tipo } as NodoMundo;
}

function ids(nodos: NodoMundo[]): string {
  return nodos.map((n) => n.id).join(',');
}

function main(): void {
  const raiz = nodo('raiz', 'mazmorra');
  const zona = nodo('zona-abierto-1', 'abierto');
  const casaHost = nodo('casa-host', 'personal');
  const casaGuest = nodo('casa-guest', 'personal');
  const parcela = nodo('parcela-v2-host', 'personal');

  assert(
    ids(nodosParaMundoCompacto([raiz, zona, casaHost, casaGuest, parcela], 'raiz')) === 'raiz,zona-abierto-1',
    'sin personales ajenos: el mensaje compacto no arrastra casas ni parcelas',
  );
  assert(
    ids(nodosParaMundoCompacto([raiz, casaHost], 'casa-host')) === 'raiz,casa-host',
    'el nodo personal activo sí viaja (el invitado está dentro)',
  );
  assert(
    ids(nodosParaMundoCompacto([raiz, zona], 'raiz')) === 'raiz,zona-abierto-1',
    'sin personales el filtro no cambia nada',
  );
  assert(
    ids(nodosParaMundoCompacto([casaGuest], 'casa-host')) === '',
    'un personal que no es el activo se queda fuera aunque sea el único',
  );

  console.log(`${ok}/${total} ok`);
}

main();
