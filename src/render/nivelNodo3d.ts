/**
 * Qué se construye en 3D según el nivel de streaming del nodo.
 *
 * Vive fuera de `Renderer3D` para poder probarlo sin GPU: el renderer solo
 * obedece el plan. Los niveles vienen de `src/world/streaming.ts` y el
 * presupuesto de `spec-01-migracion-3d.md` §6 y §8.
 */
import type { Ambiente } from '../world/ambiente';
import type { NivelNodo } from '../world/streaming';

export interface PlanNodo3d {
  /** `malla` = geometría por celda (recibe luz y sombra); `plano` = miniatura; `ninguno` = no se dibuja. */
  suelo: 'malla' | 'plano' | 'ninguno';
  muros: boolean;
  arquitectura: boolean;
  props: boolean;
  /** `viva` = se recalcula cada tick; `bake` = una pasada al construir; `ninguna` = no participa. */
  niebla: 'viva' | 'bake' | 'ninguna';
}


/** Estilo del material de los muros según el tema (la casa no es de piedra). */
export type EstiloMuros = 'ladrillo' | 'yeso' | 'ninguno';

export function estiloDeMuros(ambiente: Ambiente): EstiloMuros {
  if (ambiente === 'dungeon') return 'ladrillo';
  if (ambiente === 'casa') return 'yeso';
  return 'ninguno';
}

/**
 * `hot` conserva niebla horneada: recortarla del todo enseñaría celdas no
 * exploradas en el borde de la pantalla, y recalcularla a 4 Hz no aporta nada
 * fuera del nodo activo.
 */
export function planDeNodo(nivel: NivelNodo, ambiente: Ambiente): PlanNodo3d {
  if (nivel === 'cold') {
    return { suelo: 'ninguno', muros: false, arquitectura: false, props: false, niebla: 'ninguna' };
  }
  if (nivel === 'lod') {
    return { suelo: 'plano', muros: false, arquitectura: false, props: false, niebla: 'ninguna' };
  }
  const conMuros = estiloDeMuros(ambiente) !== 'ninguno';
  return {
    suelo: 'malla',
    muros: conMuros,
    arquitectura: conMuros,
    props: true,
    niebla: nivel === 'activo' ? 'viva' : 'bake',
  };
}

/** Bytes de una textura RGBA (4 bytes por texel por defecto). */
export function estimarMemoriaTextura(ancho: number, alto: number, bytesPorTexel = 4): number {
  const w = Math.max(0, Math.floor(ancho));
  const h = Math.max(0, Math.floor(alto));
  return w * h * bytesPorTexel;
}
