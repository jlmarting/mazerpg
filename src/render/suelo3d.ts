/**
 * Dimensionado y generación de la textura de suelo 3D.
 *
 * El suelo se pinta con el cache 2D del nodo; a 32 px/celda un nodo 80×80
 * ocuparía 2560² (~26 MB en GPU) y varios nodos no caben en un móvil. El
 * estilo pixel-art tolera bien resoluciones menores: 8 px/celda (mazmorra) y
 * 16 (casa, donde el detalle importa).
 */
import { Renderer, type NodoRender } from '../core/Renderer';
import type { GameConfig } from '../types';
import type { Ambiente } from '../world/ambiente';

export type AmbienteSuelo = 'dungeon' | 'casa' | 'campo' | 'exterior';

export const MAX_LADO_TEXTURA = 2048;

export function texelPorCelda(ambiente: AmbienteSuelo): number {
  return ambiente === 'casa' ? 16 : 8;
}

/** Reduce los texeles por celda si el nodo excede el límite de la GPU. */
export function texelAjustado(
  filas: number,
  columnas: number,
  texel: number,
  maxLado: number = MAX_LADO_TEXTURA,
): number {
  const mayor = Math.max(filas, columnas, 1);
  if (mayor * texel <= maxLado) return texel;
  return Math.max(1, Math.floor(maxLado / mayor));
}

export function dimsTexturaNodo(
  filas: number,
  columnas: number,
  texel: number,
): { ancho: number; alto: number } {
  return {
    ancho: Math.max(1, Math.round(columnas * texel)),
    alto: Math.max(1, Math.round(filas * texel)),
  };
}

/**
 * Genera el canvas de suelo de un nodo reutilizando el pintado 2D (cache de
 * suelo y muros) a la resolución pedida. El canvas devuelto se sube como
 * textura en el renderer 3D y se libera con el nodo.
 */
export function crearTexturaNodo(
  nodo: NodoRender,
  config: GameConfig,
  texel: number,
  ambiente: Ambiente,
  spriteManager?: Renderer['spriteManager'],
  conDetalles = true,
): HTMLCanvasElement {
  const { ancho, alto } = dimsTexturaNodo(nodo.filas, nodo.columnas, texel);
  const canvas = document.createElement('canvas');
  canvas.width = ancho;
  canvas.height = alto;

  const auxiliar = new Renderer(canvas);
  // El pintado usa los sprites del juego (suelo, muros, casa); sin ellos cae al
  // relleno blanco de emergencia. Se comparte el SpriteManager real.
  if (spriteManager) auxiliar.spriteManager = spriteManager;
  auxiliar.setAmbiente(ambiente);
  const configTextura = {
    ...config,
    TAMANO_CELDA: texel,
    ALTO_UI_TOP: 0,
    CELDAS_VISIBLES_X: nodo.columnas,
    CELDAS_VISIBLES_Y: nodo.filas,
  };
  if (conDetalles) auxiliar.pintarNodoPara3D(nodo, configTextura);
  else auxiliar.pintarSoloCache(nodo, configTextura);
  return canvas;
}
