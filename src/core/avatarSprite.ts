/**
 * Núcleo puro del sprite de avatar (formato v2).
 *
 * Un sprite es un mapa de frames 32×32 indexados por `clase_genero_estado_idx`.
 * Cada frame va comprimido con RLE en pares (índice de paleta, repeticiones) y
 * codificado en base64. Sin DOM ni red: testeable y reutilizable por editor y
 * compositor.
 */

export const ANCHO_SPRITE = 32;
export const ALTO_SPRITE = 32;
export const PIXELES_SPRITE = ANCHO_SPRITE * ALTO_SPRITE;
export const MAX_BYTES_SPRITE = 16384;

export interface SpriteFrameAvatar {
  /** Pares (índice 0-15, repeticiones 1-255) en base64; suma = 1024 píxeles. */
  rle: string;
}

export interface SpriteAvatar {
  version: 1;
  ancho: 32;
  alto: 32;
  frames: Record<string, SpriteFrameAvatar>;
}

const FRAME_KEY_RX = /^(guerrero|explorador|mago)_(m|f)_(idle|walking|attacking|defending|fallen)_\d+$/;

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function base64DeBytes(bytes: number[]): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * Codifica 1024 píxeles (índices 0–15) con RLE. Los tramos se parten a 255;
 * un píxel fuera de rango lanza (es un fallo de programación, no dato externo).
 */
export function codificarRLE(pixeles: Uint8Array): string {
  if (pixeles.length !== PIXELES_SPRITE) {
    throw new Error(`sprite: se esperaban ${PIXELES_SPRITE} píxeles, llegaron ${pixeles.length}`);
  }
  const bytes: number[] = [];
  let i = 0;
  while (i < pixeles.length) {
    const indice = pixeles[i];
    if (indice < 0 || indice > 15) {
      throw new Error(`sprite: índice de paleta fuera de rango (${indice})`);
    }
    let run = 1;
    while (i + run < pixeles.length && pixeles[i + run] === indice && run < 255) run++;
    bytes.push(indice, run);
    i += run;
  }
  return base64DeBytes(bytes);
}

/** Decodifica un RLE; devuelve null si la forma, los índices o la suma no cuadran. */
export function decodificarRLE(rle: string): Uint8Array | null {
  if (typeof rle !== 'string' || rle.length === 0) return null;
  let bin: string;
  try {
    bin = atob(rle);
  } catch {
    return null;
  }
  if (bin.length === 0 || bin.length % 2 !== 0) return null;
  const salida = new Uint8Array(PIXELES_SPRITE);
  let pos = 0;
  for (let i = 0; i < bin.length; i += 2) {
    const indice = bin.charCodeAt(i);
    const run = bin.charCodeAt(i + 1);
    if (indice > 15 || run === 0) return null;
    if (pos + run > PIXELES_SPRITE) return null;
    salida.fill(indice, pos, pos + run);
    pos += run;
  }
  return pos === PIXELES_SPRITE ? salida : null;
}

/** Tamaño serializado del sprite en bytes (claves y base64 son ASCII). */
export function bytesSprite(sprite: SpriteAvatar): number {
  return JSON.stringify(sprite).length;
}

/** Hash FNV-1a de los frames; estable para la clave de caché. */
export function hashSprite(sprite: SpriteAvatar): string {
  const texto = JSON.stringify(sprite.frames);
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Sanea un sprite externo: versión/dimensiones, frameKeys canónicos, RLE válido
 * y límite de tamaño. Descarta frames inválidos; si no queda ninguno o se pasa
 * del límite, devuelve null (el llamador cae a la clase).
 */
export function sanearSprite(bruto: unknown): SpriteAvatar | null {
  if (!esObjeto(bruto)) return null;
  if (bruto.version !== 1 || bruto.ancho !== ANCHO_SPRITE || bruto.alto !== ALTO_SPRITE) return null;
  if (!esObjeto(bruto.frames)) return null;

  const frames: Record<string, SpriteFrameAvatar> = {};
  for (const [clave, frame] of Object.entries(bruto.frames)) {
    if (!FRAME_KEY_RX.test(clave) || !esObjeto(frame)) continue;
    if (typeof frame.rle !== 'string' || decodificarRLE(frame.rle) === null) continue;
    frames[clave] = { rle: frame.rle };
  }
  if (Object.keys(frames).length === 0) return null;

  const sprite: SpriteAvatar = { version: 1, ancho: ANCHO_SPRITE, alto: ALTO_SPRITE, frames };
  return bytesSprite(sprite) <= MAX_BYTES_SPRITE ? sprite : null;
}
