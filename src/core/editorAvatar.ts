/**
 * Operaciones puras del editor de avatar: frame actual, píxeles, undo/redo,
 * propagación y serialización a sprite. Sin DOM: la UI es un adaptador.
 */

import {
  ALTO_SPRITE,
  ANCHO_SPRITE,
  MAX_BYTES_SPRITE,
  PIXELES_SPRITE,
  bytesSprite,
  codificarRLE,
  decodificarRLE,
  sanearSprite,
  type SpriteAvatar,
} from './avatarSprite';

export interface EditorSnapshot {
  frames: Record<string, Uint8Array>;
  actual: string;
}

export interface EditorAvatarState {
  clase: string;
  genero: 'm' | 'f';
  frames: Record<string, Uint8Array>;
  actual: string;
  undo: EditorSnapshot[];
  redo: EditorSnapshot[];
}

const MAX_UNDO = 30;

export function estadoDeFrame(frameKey: string): string {
  return frameKey.split('_')[2] ?? '';
}

function clonarFrames(frames: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const copia: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(frames)) copia[k] = new Uint8Array(v);
  return copia;
}

function snapshot(state: EditorAvatarState): EditorSnapshot {
  return { frames: clonarFrames(state.frames), actual: state.actual };
}

function conHistorial(state: EditorAvatarState): EditorAvatarState {
  const undo = [...state.undo, snapshot(state)];
  if (undo.length > MAX_UNDO) undo.shift();
  return { ...state, undo, redo: [] };
}

export function crearEstado(
  clase: string,
  genero: 'm' | 'f',
  frameKeys: string[],
  sprite?: SpriteAvatar,
): EditorAvatarState {
  const frames: Record<string, Uint8Array> = {};
  for (const clave of frameKeys) frames[clave] = new Uint8Array(PIXELES_SPRITE);
  if (sprite) {
    for (const [clave, frame] of Object.entries(sprite.frames)) {
      const pixeles = decodificarRLE(frame.rle);
      if (pixeles) frames[clave] = pixeles;
    }
  }
  const actual = frameKeys[0] ?? Object.keys(frames)[0] ?? '';
  return { clase, genero, frames, actual, undo: [], redo: [] };
}

export function cambiarFrame(state: EditorAvatarState, frameKey: string): EditorAvatarState {
  if (!(frameKey in state.frames)) return state;
  return { ...state, actual: frameKey };
}

/** Pinta un píxel (índice 0–15) y su espejo si la simetría está activa. */
export function pintar(
  state: EditorAvatarState,
  x: number,
  y: number,
  indice: number,
  simetria: boolean,
): EditorAvatarState {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return state;
  if (x < 0 || x >= ANCHO_SPRITE || y < 0 || y >= ALTO_SPRITE) return state;
  if (!Number.isInteger(indice) || indice < 0 || indice > 15) return state;
  const frame = state.frames[state.actual];
  if (!frame) return state;

  const siguiente = conHistorial(state);
  const copia = new Uint8Array(frame);
  copia[y * ANCHO_SPRITE + x] = indice;
  if (simetria) {
    const espejo = ANCHO_SPRITE - 1 - x;
    copia[y * ANCHO_SPRITE + espejo] = indice;
  }
  siguiente.frames = { ...siguiente.frames, [state.actual]: copia };
  return siguiente;
}

export function indiceEn(state: EditorAvatarState, x: number, y: number): number | null {
  if (x < 0 || x >= ANCHO_SPRITE || y < 0 || y >= ALTO_SPRITE) return null;
  const frame = state.frames[state.actual];
  if (!frame) return null;
  return frame[y * ANCHO_SPRITE + x];
}

export function deshacer(state: EditorAvatarState): EditorAvatarState {
  if (state.undo.length === 0) return state;
  const undo = [...state.undo];
  const previo = undo.pop() as EditorSnapshot;
  const redo = [...state.redo, snapshot(state)];
  return { ...state, frames: previo.frames, actual: previo.actual, undo, redo };
}

export function rehacer(state: EditorAvatarState): EditorAvatarState {
  if (state.redo.length === 0) return state;
  const redo = [...state.redo];
  const siguiente = redo.pop() as EditorSnapshot;
  const undo = [...state.undo, snapshot(state)];
  return { ...state, frames: siguiente.frames, actual: siguiente.actual, undo, redo };
}

/** Copia el frame actual al resto del estado o a todos los frames. */
export function propagar(state: EditorAvatarState, destino: 'estado' | 'todos'): EditorAvatarState {
  const origen = state.frames[state.actual];
  if (!origen) return state;
  const estado = estadoDeFrame(state.actual);
  const objetivos = Object.keys(state.frames).filter((k) =>
    k !== state.actual && (destino === 'todos' || estadoDeFrame(k) === estado),
  );
  if (objetivos.length === 0) return state;

  const siguiente = conHistorial(state);
  const frames = { ...siguiente.frames };
  for (const k of objetivos) frames[k] = new Uint8Array(origen);
  siguiente.frames = frames;
  return siguiente;
}

export function resetFrame(state: EditorAvatarState): EditorAvatarState {
  if (!state.frames[state.actual]) return state;
  const siguiente = conHistorial(state);
  siguiente.frames = { ...siguiente.frames, [state.actual]: new Uint8Array(PIXELES_SPRITE) };
  return siguiente;
}

export function resetEstado(state: EditorAvatarState): EditorAvatarState {
  const estado = estadoDeFrame(state.actual);
  const objetivos = Object.keys(state.frames).filter((k) => estadoDeFrame(k) === estado);
  if (objetivos.length === 0) return state;
  const siguiente = conHistorial(state);
  const frames = { ...siguiente.frames };
  for (const k of objetivos) frames[k] = new Uint8Array(PIXELES_SPRITE);
  siguiente.frames = frames;
  return siguiente;
}

export function resetTodo(state: EditorAvatarState): EditorAvatarState {
  const siguiente = conHistorial(state);
  const frames: Record<string, Uint8Array> = {};
  for (const k of Object.keys(state.frames)) frames[k] = new Uint8Array(PIXELES_SPRITE);
  siguiente.frames = frames;
  return siguiente;
}

/** Sprite serializado sin validar tamaño (para medir en el editor). */
export function spriteCrudo(state: EditorAvatarState): SpriteAvatar | null {
  const frames: Record<string, { rle: string }> = {};
  for (const [clave, pixeles] of Object.entries(state.frames)) {
    if (pixeles.every((v) => v === 0)) continue;
    frames[clave] = { rle: codificarRLE(pixeles) };
  }
  if (Object.keys(frames).length === 0) return null;
  return { version: 1, ancho: 32, alto: 32, frames };
}

export function bytesEditor(state: EditorAvatarState): number {
  const crudo = spriteCrudo(state);
  return crudo ? bytesSprite(crudo) : 0;
}

export function superaLimite(state: EditorAvatarState): boolean {
  return bytesEditor(state) > MAX_BYTES_SPRITE;
}

/** Sprite saneado y dentro de límite, o null si está vacío o se pasa. */
export function aSprite(state: EditorAvatarState): SpriteAvatar | null {
  const crudo = spriteCrudo(state);
  if (!crudo) return null;
  return sanearSprite(crudo);
}
