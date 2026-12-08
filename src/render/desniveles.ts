/**
 * Desniveles visuales del mundo 3D.
 *
 * El suelo **es plano**. Antes las zonas de 12x12 celdas subian o bajaban hasta
 * 28 cm, y esos escalones costaban mas de lo que aportaban: entidades que
 * flotaban o se hundian al cruzar de zona, props apoyados a distinta altura que
 * su baldosa, una camara que daba tirones y costuras visibles en el suelo.
 *
 * Solo queda el agua, que es una depresion real del terreno y no un escalon:
 * las celdas de agua siguen hundidas.
 */
import type { Celda } from '../world/Celda';

/** Cunato se hunde una celda de agua respecto al suelo. */
export const ALTURA_AGUA = -0.45;

/** Altura visual del suelo de una celda. Plano salvo el agua, que esta hundida. */
export function alturaDeCelda(celda: Celda): number {
  return celda.tipoTerreno === 'agua' ? ALTURA_AGUA : 0;
}
