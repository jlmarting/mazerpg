/**
 * Rótulos proyectados de entidades en 3D.
 *
 * Paridad con el 2D (`Renderer.dibujarEntidad` → `dibujarEtiquetaNombre`):
 * el nombre flotante es para identificar **otros jugadores**, no enemigos ni
 * el propio avatar.
 */
import type { IEntidadRPG } from '../types';
import { prefijoEntidad } from './entidadVisual';

export function debeRotular(entidad: IEntidadRPG, esLocal: boolean): boolean {
  if (esLocal) return false;
  return !prefijoEntidad(entidad).esNPC;
}
