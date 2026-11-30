import {
  crearEstado,
  cambiarFrame,
  pintar,
  indiceEn,
  deshacer,
  rehacer,
  propagar,
  resetFrame,
  resetEstado,
  resetTodo,
  aSprite,
  bytesEditor,
  superaLimite,
  estadoDeFrame,
  type EditorAvatarState,
} from './editorAvatar';
import { decodificarRLE, PIXELES_SPRITE } from './avatarSprite';

/**
 * T2 (ronda 20261130a) — operaciones puras del editor: pintar, simetría,
 * undo/redo, propagación, reset y serialización con límite.
 */

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) {
    throw new Error(`FALLO: ${mensaje}`);
  }
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

const KEYS = ['guerrero_m_idle_0', 'guerrero_m_walking_0', 'guerrero_m_walking_1'];

function main(): void {
  let e: EditorAvatarState = crearEstado('guerrero', 'm', KEYS);
  assert(e.actual === KEYS[0], 'el frame inicial es el primero del contrato');
  assert(Object.values(e.frames).every((p) => p.every((v) => v === 0)), 'los frames empiezan vacíos');

  e = pintar(e, 5, 5, 3, false);
  assert(indiceEn(e, 5, 5) === 3, 'pintar deja el índice en el píxel');
  assert(indiceEn(e, 26, 5) === 0, 'sin simetría el espejo queda vacío');

  e = deshacer(e);
  assert(indiceEn(e, 5, 5) === 0, 'deshacer recupera el frame anterior');
  e = rehacer(e);
  assert(indiceEn(e, 5, 5) === 3, 'rehacer repone el píxel');

  let sim = crearEstado('guerrero', 'm', KEYS);
  sim = pintar(sim, 5, 5, 4, true);
  assert(indiceEn(sim, 5, 5) === 4 && indiceEn(sim, 26, 5) === 4, 'la simetría pinta el píxel espejo');

  let prop = crearEstado('guerrero', 'm', KEYS);
  prop = cambiarFrame(prop, 'guerrero_m_walking_0');
  prop = pintar(prop, 1, 1, 2, false);
  prop = propagar(prop, 'estado');
  prop = cambiarFrame(prop, 'guerrero_m_walking_1');
  assert(indiceEn(prop, 1, 1) === 2, 'propagar al estado copia al mismo estado');
  prop = cambiarFrame(prop, 'guerrero_m_idle_0');
  assert(indiceEn(prop, 1, 1) === 0, 'propagar al estado no toca otros estados');

  prop = cambiarFrame(prop, 'guerrero_m_walking_0');
  prop = pintar(prop, 2, 2, 5, false);
  prop = propagar(prop, 'todos');
  prop = cambiarFrame(prop, 'guerrero_m_idle_0');
  assert(indiceEn(prop, 2, 2) === 5, 'propagar a todos copia a todos los frames');

  let reset = crearEstado('guerrero', 'm', KEYS);
  reset = pintar(reset, 3, 3, 1, false);
  reset = resetFrame(reset);
  assert(indiceEn(reset, 3, 3) === 0, 'reset de frame vacía el actual');
  reset = pintar(reset, 3, 3, 1, false);
  reset = propagar(reset, 'todos');
  reset = resetEstado(reset);
  assert(indiceEn(reset, 3, 3) === 0, 'reset de estado vacía sus frames');
  reset = cambiarFrame(reset, 'guerrero_m_idle_0');
  reset = pintar(reset, 4, 4, 1, false);
  reset = resetTodo(reset);
  assert(Object.values(reset.frames).every((p) => p.every((v) => v === 0)), 'reset total vacía todo');

  assert(estadoDeFrame('guerrero_m_walking_2') === 'walking', 'estadoDeFrame extrae el estado');

  let solo = crearEstado('guerrero', 'm', KEYS);
  solo = pintar(solo, 0, 0, 7, false);
  const sprite = aSprite(solo);
  assert(sprite !== null && Object.keys(sprite.frames).length === 1, 'solo se serializa el frame con píxeles');
  const pixeles = decodificarRLE(sprite!.frames['guerrero_m_idle_0'].rle);
  assert(pixeles !== null && pixeles[0] === 7, 'el sprite conserva el píxel pintado');

  const vacio = crearEstado('guerrero', 'm', KEYS);
  assert(aSprite(vacio) === null, 'un editor vacío no produce sprite');

  const muchas = Array.from({ length: 14 }, (_, i) => `guerrero_m_walking_${i}`);
  const framesGrande: Record<string, Uint8Array> = {};
  for (const k of muchas) {
    const p = new Uint8Array(PIXELES_SPRITE);
    for (let i = 0; i < PIXELES_SPRITE; i++) p[i] = i % 2;
    framesGrande[k] = p;
  }
  const grande: EditorAvatarState = { clase: 'guerrero', genero: 'm', frames: framesGrande, actual: muchas[0], undo: [], redo: [] };
  assert(bytesEditor(grande) > 0, 'el sprite grande tiene peso');
  assert(superaLimite(grande), 'el sprite grande supera el límite');
  assert(aSprite(grande) === null, 'un sprite por encima del límite no se guarda');

  const cargado = crearEstado('guerrero', 'm', KEYS, sprite!);
  assert(indiceEn(cargado, 0, 0) === 7, 'crearEstado carga los píxeles de un sprite existente');

  console.log(`\n${ok}/${total} asserts del editor en verde`);
}

main();
