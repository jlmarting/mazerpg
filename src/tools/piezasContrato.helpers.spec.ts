import {
  planificarAtlasPiezas,
  validarContratoPiezas,
  frameKeysConocidos,
  RANURAS_PIEZA,
  ANCHO_FRAME,
  ALTO_FRAME,
  type PiezasEntrada,
  type PiezasV2Doc,
} from './artistaNucleo';
import { SpriteConfig } from '../core/SpriteConfig';

/**
 * T3 (ronda 20261016a) — contrato de piezas v2 (plan-02):
 * atlas `pieces_v2` con anclas implícitas (0,0,32,32), `piezas_v2.json`
 * (version 2, variantes con lista de frames, rects derivados) y validador
 * de contrato. Rojo antes de implementar.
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

function frameConArte(): Uint8ClampedArray {
  const d = new Uint8ClampedArray(ANCHO_FRAME * ALTO_FRAME * 4);
  d[0] = 200; d[1] = 40; d[2] = 40; d[3] = 255;
  return d;
}

function frameVacio(): Uint8ClampedArray {
  return new Uint8ClampedArray(ANCHO_FRAME * ALTO_FRAME * 4);
}

// ---------- ranuras ----------
{
  assert(RANURAS_PIEZA.length === 4, 'cuatro ranuras de pieza (pelo, torso, piernas, casco)');
  assert(RANURAS_PIEZA.includes('pelo') && RANURAS_PIEZA.includes('casco'), 'ranuras conocidas presentes');
}

// ---------- planificarAtlasPiezas ----------
{
  const entrada: PiezasEntrada = {
    'peinado-coleta': {
      ranura: 'pelo',
      generos: ['m', 'f'],
      frames: [
        { frameKey: 'explorador_m_idle_0', datos: frameConArte() },
        { frameKey: 'explorador_m_walking_0', datos: frameConArte() },
        { frameKey: 'explorador_m_idle_0', datos: frameConArte() }, // duplicado
      ],
    },
    'casco-nuevo': {
      ranura: 'casco',
      generos: ['m'],
      frames: [
        { frameKey: 'explorador_m_idle_0', datos: frameConArte() },
        { frameKey: 'explorador_m_attacking_0', datos: frameVacio() }, // sin arte → fuera
      ],
    },
  };
  const { filas, doc, dimensiones } = planificarAtlasPiezas(entrada, 16);

  assert(filas.length === 3, `una fila por variante × frameKey con arte (${filas.length})`);
  const posiciones = new Set(filas.map((f) => `${f.rect.x},${f.rect.y}`));
  assert(posiciones.size === filas.length, 'las filas no comparten celda del atlas');
  assert(dimensiones.w === 16 * ANCHO_FRAME, `ancho del atlas = columnas × frame (${dimensiones.w})`);
  assert(dimensiones.h === ALTO_FRAME, `alto del atlas = filas necesarias (${dimensiones.h})`);
  assert(doc.version === 2, 'el documento declara version 2');
  assert(doc.atlas === 'pieces_v2', 'el documento apunta al atlas pieces_v2');
  assert(doc.variantes['peinado-coleta'].frames.length === 2, 'el duplicado se colapsa a un frame');
  assert(!('anclas' in doc.variantes['peinado-coleta']), 'sin anclas por frame: implícitas (0,0,32,32)');
  assert(doc.variantes['casco-nuevo'].frames.length === 1, 'el frame sin arte se omite');
  const rect = doc.rects['casco-nuevo|explorador_m_idle_0'];
  assert(rect && rect.w === ANCHO_FRAME && rect.h === ALTO_FRAME, 'rects derivados de 32×32');
  assert(filas.every((f) => f.rect.x >= 0 && f.rect.y >= 0), 'ninguna fila cae fuera del atlas');

  // variante sin arte → error explícito (no un doc silenciosamente vacío)
  let lanzo = false;
  try {
    planificarAtlasPiezas({ vacia: { ranura: 'pelo', generos: ['m'], frames: [{ frameKey: 'explorador_m_idle_0', datos: frameVacio() }] } });
  } catch {
    lanzo = true;
  }
  assert(lanzo, 'una variante sin arte lanza en vez de exportar humo');
}

// ---------- frameKeysConocidos ----------
{
  const claves = frameKeysConocidos(SpriteConfig.mapeo);
  assert(claves.length > 50, `frameKeys conocidos del mapeo (${claves.length})`);
  assert(claves.includes('explorador_m_idle_0'), 'incluye masculinos (jugadores)');
  assert(claves.includes('explorador_f_idle_0'), 'incluye femeninos (jugadoras)');
  assert(new Set(claves).size === claves.length, 'sin duplicados');
}

// ---------- validarContratoPiezas ----------
{
  const entrada: PiezasEntrada = {
    'peinado-coleta': {
      ranura: 'pelo',
      generos: ['m'],
      frames: [
        { frameKey: 'explorador_m_idle_0', datos: frameConArte() },
        { frameKey: 'explorador_m_walking_0', datos: frameConArte() },
      ],
    },
  };
  const base = planificarAtlasPiezas(entrada, 16);
  const conocidos = frameKeysConocidos(SpriteConfig.mapeo);

  assert(validarContratoPiezas(base.doc, base.dimensiones, { frameKeys: conocidos }).length === 0, 'el contrato válido no da errores');

  const fuera = JSON.parse(JSON.stringify(base.doc)) as PiezasV2Doc;
  fuera.rects['peinado-coleta|explorador_m_idle_0'].x = base.dimensiones.w + 64;
  const e1 = validarContratoPiezas(fuera, base.dimensiones, { frameKeys: conocidos });
  assert(e1.some((e) => e.includes('fuera del atlas')), `detecta rect fuera del atlas («${e1[0]}»)`);

  const raro = JSON.parse(JSON.stringify(base.doc)) as PiezasV2Doc;
  raro.rects['peinado-coleta|clase_inventada_0'] = { x: 0, y: 32, w: 32, h: 32 };
  raro.variantes['peinado-coleta'].frames.push('clase_inventada_0');
  const e2 = validarContratoPiezas(raro, base.dimensiones, { frameKeys: conocidos });
  assert(e2.some((e) => e.includes('frameKey desconocido')), 'detecta frameKey que no existe en sprites.json');

  const sinRect = JSON.parse(JSON.stringify(base.doc)) as PiezasV2Doc;
  delete sinRect.rects['peinado-coleta|explorador_m_walking_0'];
  const e3 = validarContratoPiezas(sinRect, base.dimensiones, { frameKeys: conocidos });
  assert(e3.some((e) => e.includes('sin rect')), 'detecta frame listado sin rect en el atlas');

  const sinFrames = JSON.parse(JSON.stringify(base.doc)) as PiezasV2Doc;
  sinFrames.variantes['peinado-coleta'].frames = [];
  const e4 = validarContratoPiezas(sinFrames, base.dimensiones, { frameKeys: conocidos });
  assert(e4.some((e) => e.includes('sin frames')), 'detecta variante sin frames');

  const malaRanura = JSON.parse(JSON.stringify(base.doc)) as PiezasV2Doc;
  malaRanura.variantes['peinado-coleta'].ranura = 'bolsillo';
  const e5 = validarContratoPiezas(malaRanura, base.dimensiones, { frameKeys: conocidos });
  assert(e5.some((e) => e.includes('ranura inválida')), 'detecta ranura fuera de las cuatro válidas');

  const tonosMal = validarContratoPiezas(base.doc, base.dimensiones, {
    frameKeys: conocidos,
    tonos: { 'peinado-coleta|explorador_m_idle_0': ['#123456'] },
  });
  assert(tonosMal.some((e) => e.includes('fuera de paleta')), 'detecta tono fuera de la paleta del proyecto');
}

console.log(`\n${ok}/${total} aserciones en verde`);
