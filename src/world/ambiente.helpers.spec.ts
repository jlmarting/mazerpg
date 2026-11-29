import { ambienteDeMensaje, ambienteDeNodo, type Ambiente } from './ambiente';
import type { GenSpec, NodoMundo } from './mundo';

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

function gen(nombre: string): GenSpec {
  return { nombre, version: 1, seed: 1, params: {} };
}

function nodo(
  tipo: NodoMundo['tipo'],
  nombreGen: string,
  id = `nodo-${tipo}`,
): Pick<NodoMundo, 'id' | 'tipo' | 'gen'> {
  return { id, tipo, gen: gen(nombreGen) };
}

function main(): void {
  assert(ambienteDeNodo(nodo('personal', 'isla')) === 'exterior', 'personal + isla ⇒ exterior');
  assert(ambienteDeNodo(nodo('personal', 'planta')) === 'casa', 'personal + planta ⇒ casa');
  assert(ambienteDeNodo(nodo('abierto', 'abierto')) === 'campo', 'abierto ⇒ campo');
  assert(ambienteDeNodo(nodo('mazmorra', 'mazmorra')) === 'dungeon', 'mazmorra ⇒ dungeon');
  assert(ambienteDeNodo(nodo('natural', 'natural')) === 'dungeon', 'natural ⇒ dungeon');
  assert(ambienteDeNodo(nodo('planta', 'planta')) === 'dungeon', 'planta sin dueño ⇒ dungeon');

  const sintetico: Pick<NodoMundo, 'id' | 'tipo' | 'gen'> = {
    id: '__laberinto__',
    tipo: 'mazmorra',
    gen: gen('mazmorra'),
  };
  assert(ambienteDeNodo(sintetico, 'campo') === 'campo', 'el nodo sintético conserva el ambiente previo');
  assert(ambienteDeNodo(sintetico) === 'dungeon', 'sin ambiente previo cae en dungeon');

  assert(ambienteDeMensaje('exterior') === 'exterior', 'el mensaje de red transporta exterior');
  assert(ambienteDeMensaje('casa') === 'casa', 'el mensaje conserva casa');
  assert(ambienteDeMensaje('lava') === 'dungeon', 'ambiente de mensaje desconocido ⇒ dungeon');
  assert(ambienteDeMensaje(undefined) === 'dungeon', 'ambiente ausente ⇒ dungeon');

  const cubiertos: Ambiente[] = ['dungeon', 'casa', 'campo', 'exterior'];
  assert(new Set(cubiertos).size === 4, 'los cuatro ambientes son distintos');

  console.log(`ambiente: ${ok}/${total} ok`);
}

main();
