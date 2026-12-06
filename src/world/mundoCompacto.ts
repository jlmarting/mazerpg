/**
 * Qué nodos viajan en el mensaje `mundo` compacto.
 *
 * Los personales NO activos se quedan fuera: la parcela 50×50 serializada pesa
 * ~28 KB cada una y dos parcelas eran el 66 % del payload (86 KB > límite de
 * 64 KB), lo que hacía caer al host al mensaje `mapa`. El invitado no necesita
 * esos nodos hasta pisarlos: el host envía `mapa` al entrar, y su propia casa
 * la aporta desde su almacenamiento local (`nodoPropioParaConector`).
 */
import type { NodoMundo } from './mundo';

export function nodosParaMundoCompacto(nodos: Iterable<NodoMundo>, activoId: string): NodoMundo[] {
  const salida: NodoMundo[] = [];
  for (const nodo of nodos) {
    if (nodo.tipo === 'personal' && nodo.id !== activoId) continue;
    salida.push(nodo);
  }
  return salida;
}
