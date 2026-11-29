import { hashCelda } from '../world/autotile';

/** Rango de celdas virtuales que cubren el área de juego (incluye las del nodo). */
export interface RectCeldas {
  fInicio: number;
  fFin: number;
  cInicio: number;
  cFin: number;
}

/**
 * Celdas del plano virtual que hay que pintar para cubrir el canvas, alineadas con la
 * rejilla del nodo (misma x/y por celda). Se pinta una celda de margen a cada lado para
 * que el zoom no descubra huecos.
 */
export function rangoCeldasMar(
  filaOffset: number,
  colOffset: number,
  tam: number,
  ancho: number,
  altoJuego: number,
): RectCeldas {
  return {
    fInicio: Math.floor(filaOffset) - 1,
    fFin: Math.ceil(filaOffset + altoJuego / tam) + 1,
    cInicio: Math.floor(colOffset) - 1,
    cFin: Math.ceil(colOffset + ancho / tam) + 1,
  };
}

/** Azul base del mar para una celda (real o virtual); misma función ⇒ sin costura. */
export function colorAgua(fila: number, columna: number): string {
  const h = hashCelda(fila + 31, columna + 17);
  const azul = 100 + Math.floor(h * 35);
  return `rgb(${30 + Math.floor(h * 20)}, ${azul}, ${180 + Math.floor(h * 40)})`;
}

/** Pinta una celda de mar con la misma textura que el agua del nodo. */
export function pintarCeldaMar(
  ctx: CanvasRenderingContext2D,
  fila: number,
  columna: number,
  x: number,
  y: number,
  tam: number,
): void {
  const h = hashCelda(fila + 31, columna + 17);
  ctx.fillStyle = colorAgua(fila, columna);
  ctx.fillRect(x, y, tam, tam);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  const ancho = Math.max(1, tam * (0.12 + h * 0.2));
  ctx.fillRect(x + tam * 0.2, y + tam * (0.3 + h * 0.4), ancho, Math.max(1, tam * 0.06));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
  ctx.fillRect(x, y + tam * 0.85, tam, Math.max(1, tam * 0.08));
}
