/**
 * Matemática de la cámara 3D cenital (yaw 0: norte arriba, cámara al sur).
 *
 * Convención de coordenadas: 1 celda = 1 unidad. `x = columna + 0.5`,
 * `z = fila + 0.5`, `y` hacia arriba. El centro de la celda (c, f) es
 * (c + 0.5, f + 0.5), así que los planes y las cajas no necesitan correcciones.
 */

export const PITCH = (55 * Math.PI) / 180;
/**
 * Distancia a zoom 1. Calibrada para que la vista cubra ~24 celdas de fondo,
 * el mismo alto que la banda jugable del 2D (40×24 celdas en 1280×800).
 */
export const DIST_BASE = 24;

const TRANSFORM_CERO = { df: 0, dc: 0 };

/** Distancia de cámara para un zoom dado (mayor zoom = más cerca). */
export function distanciaDeZoom(zoom: number): number {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return DIST_BASE / z;
}

/** Celda (local o con transform de nodo) → posición de mundo. */
export function celdaAPosicion(
  fila: number,
  columna: number,
  transform: { df: number; dc: number } = TRANSFORM_CERO,
): { x: number; y: number; z: number } {
  return {
    x: columna + transform.dc + 0.5,
    y: 0,
    z: fila + transform.df + 0.5,
  };
}

/** Centro de la banda jugable en coordenadas de mundo (celdas). */
export function centroDeVista(
  offset: { colOffset: number; filaOffset: number },
  ancho: number,
  alto: number,
  altoTop: number,
  altoBottom: number,
  tamCelda: number,
): { x: number; z: number } {
  return {
    x: offset.colOffset + ancho / (2 * tamCelda),
    z: offset.filaOffset + (alto - altoTop - altoBottom) / (2 * tamCelda),
  };
}

/** Posición de la cámara al sur del centro, elevada según PITCH. */
export function posicionCamara(
  centro: { x: number; z: number },
  zoom: number,
  yaw = 0,
  pitch: number = PITCH,
): { x: number; y: number; z: number } {
  const d = distanciaDeZoom(zoom);
  return {
    x: centro.x + d * Math.cos(pitch) * Math.sin(yaw),
    y: d * Math.sin(pitch),
    z: centro.z + d * Math.cos(pitch) * Math.cos(yaw),
  };
}

/** Límites de la órbita: ni a ras de suelo ni cenital puro. */
export const PITCH_MIN = (32 * Math.PI) / 180;
export const PITCH_MAX = (72 * Math.PI) / 180;

export function acotarPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return PITCH;
  return Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch));
}
