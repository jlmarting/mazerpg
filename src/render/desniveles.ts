/**
 * Desniveles visuales del mundo 3D.
 *
 * La lógica sigue siendo 2D: la altura **no** cambia colisión ni red. Solo
 * cambia la `y` del suelo, de las entidades y de la cámara. Zonas de 12×12
 * celdas comparten altura para que los escalones sean legibles.
 */
import type { Celda } from '../world/Celda';

export const ALTURA_AGUA = -0.45;
export const ALTURAS_ZONA = [0, 0, 0, 0.28, -0.22] as const;

/** Altura visual de una zona (determinista por nodo). */
export function alturaDeZona(fila: number, columna: number, semilla: number): number {
  const zf = Math.floor(fila / 12);
  const zc = Math.floor(columna / 12);
  let h = (zf * 73856093) ^ (zc * 19349663) ^ (semilla * 83492791);
  h = Math.abs(h);
  return ALTURAS_ZONA[h % ALTURAS_ZONA.length];
}

/** Altura visual del suelo de una celda. */
export function alturaDeCelda(
  celda: Celda,
  fila: number,
  columna: number,
  semilla: number,
): number {
  if (celda.tipoTerreno === 'agua') return ALTURA_AGUA;
  if (!celda.esTransitable) return 0;
  return alturaDeZona(fila, columna, semilla);
}
