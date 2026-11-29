import type { NodoMundo } from './mundo';

/** Tema de render con el que se pinta un nodo. */
export type Ambiente = 'dungeon' | 'casa' | 'campo' | 'exterior';

/**
 * Deriva el tema de render del nodo: el tipo manda y, dentro de los personales,
 * el generador distingue el interior de la casa de la parcela exterior.
 * El nodo sintético (`__laberinto__`, antes de tener mundo) conserva el ambiente previo.
 */
export function ambienteDeNodo(
  nodo: Pick<NodoMundo, 'id' | 'tipo'> & { gen: { nombre: string } },
  previo: Ambiente = 'dungeon',
): Ambiente {
  if (nodo.id === '__laberinto__') return previo;
  if (nodo.tipo === 'personal') {
    return nodo.gen.nombre === 'isla' ? 'exterior' : 'casa';
  }
  if (nodo.tipo === 'abierto') return 'campo';
  return 'dungeon';
}

/** Normaliza el `ambiente` que llega por mensaje de red (valores desconocidos → dungeon). */
export function ambienteDeMensaje(valor: unknown): Ambiente {
  if (valor === 'casa' || valor === 'campo' || valor === 'exterior' || valor === 'dungeon') {
    return valor;
  }
  return 'dungeon';
}
