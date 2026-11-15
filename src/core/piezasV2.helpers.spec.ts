import { combinarTablas, anclaPara, TABLA_PIEZAS, type TablaPiezas, type PiezasV2 } from './avatarTintes';

/**
 * T3 (ronda 20261016a) — consumo compatible de piezas v2 en el juego:
 * `combinarTablas` fusiona v1 + v2 con anclas implícitas (0,0,32,32) por
 * frameKey; con v2 vacío la tabla v1 queda intacta (fallback).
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

const V1: TablaPiezas = {
  variantes: {
    casco: { ranura: 'casco', generos: ['m', 'f'], tipo: 'overlay', anclas: { explorador_m_idle_0: { dx: 0, dy: 0, w: 32, h: 32 } } },
    peto: { ranura: 'torso', generos: ['m', 'f'], tipo: 'remap', paleta: { torso: '#123456' } },
  },
};

// ---------- fallback: v2 vacío no toca nada ----------
{
  const tabla = combinarTablas(V1, { version: 2, atlas: 'pieces_v2', variantes: {}, rects: {} } as PiezasV2);
  assert(Object.keys(tabla.variantes).length === 2, 'v2 vacío deja la tabla v1 intacta');
  assert(anclaPara(tabla, 'casco', 'explorador_m_idle_0')?.w === 32, 'las anclas v1 se conservan');
  assert(tabla.variantes.peto.tipo === 'remap', 'las variantes remap v1 se conservan');
}

// ---------- v2 añade variantes con anclas implícitas ----------
{
  const v2: PiezasV2 = {
    version: 2,
    atlas: 'pieces_v2',
    variantes: {
      'peinado-nuevo': { ranura: 'pelo', generos: ['m'], tipo: 'overlay', frames: ['explorador_m_idle_0', 'explorador_m_walking_0'] },
    },
  };
  const tabla = combinarTablas(V1, v2);
  assert(anclaPara(tabla, 'peinado-nuevo', 'explorador_m_idle_0') !== null, 'ancla implícita (0,0,32,32) por frameKey');
  assert(JSON.stringify(anclaPara(tabla, 'peinado-nuevo', 'explorador_m_idle_0')) === JSON.stringify({ dx: 0, dy: 0, w: 32, h: 32 }), 'el ancla implícita es exactamente (0,0,32,32)');
  assert(anclaPara(tabla, 'peinado-nuevo', 'frame_sin_arte') === null, 'frame no listado → sin ancla (pieza omitida)');
  assert(tabla.variantes['peinado-nuevo'].ranura === 'pelo', 'la ranura v2 se respeta');
  assert(Object.keys(tabla.variantes).length === 3, 'v2 añade sin borrar v1');
}

// ---------- v2 gana por clave ----------
{
  const v2: PiezasV2 = {
    version: 2,
    atlas: 'pieces_v2',
    variantes: {
      casco: { ranura: 'casco', generos: ['m'], tipo: 'overlay', frames: ['explorador_m_idle_0'] },
    },
  };
  const tabla = combinarTablas(V1, v2);
  assert(tabla.variantes.casco.generos.length === 1 && tabla.variantes.casco.generos[0] === 'm', 'la variante v2 gana por clave');
  assert(anclaPara(tabla, 'casco', 'explorador_m_walking_0') === null, 'el override v2 sustituye las anclas v1 de esa clave');
}

// ---------- la tabla real del juego (v2 vacío en el repo) ----------
{
  assert(!!TABLA_PIEZAS.variantes.casco, 'la tabla real expone el casco v1');
  const pelo = TABLA_PIEZAS.variantes['pelo-largo'];
  assert(!!pelo, 'la tabla real expone las variantes v1 (pelo-largo)');
  const anclas = Object.keys(pelo?.anclas ?? {});
  assert(anclas.length > 10, `pelo-largo conserva sus ${anclas.length} anclas v1`);
}

console.log(`\n${ok}/${total} aserciones en verde`);
