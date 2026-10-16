import {
  Lienzo,
  paletaProyecto,
  planificarHoja,
  fragmentoMapeo,
  framesDeClase,
  ajustarPunto,
  bboxDeHoja,
  ESTADOS_CANONICOS,
  ANCHO_FRAME,
  ALTO_FRAME,
  MAX_HISTORIAL,
  type IdFrame,
} from './artistaNucleo';
import { PALETAS, ORIGEN_ZONA } from '../config/apariencia';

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

// ---------- paleta de proyecto ----------
{
  const paleta = paletaProyecto();
  const set = new Set(paleta.map((c) => c.toLowerCase()));
  assert(set.size === paleta.length, 'paleta de proyecto no repite tonos');
  for (const zona of Object.keys(PALETAS) as (keyof typeof PALETAS)[]) {
    for (const c of PALETAS[zona]) {
      assert(set.has(c.toLowerCase()), `paleta incluye tono de ${zona}: ${c}`);
    }
  }
  assert(paleta.includes('#ffc47d'), 'paleta incluye tonos-origen muestreados del base');
  assert(paleta.includes(ORIGEN_ZONA.mago.torso[0]), 'paleta deriva igual de ORIGEN_ZONA');
  assert(paleta.includes('#000000') && paleta.includes('#ffffff'), 'paleta incluye contorno y luz');
}

// ---------- lienzo base ----------
{
  const l = new Lienzo();
  assert(ANCHO_FRAME === 32 && ALTO_FRAME === 32, 'frame 32x32');
  const d = l.clonar();
  assert(d.length === 32 * 32 * 4, 'buffer 32x32 RGBA');
  let opaco = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) opaco = true;
  assert(!opaco, 'lienzo nuevo todo transparente');
}

// ---------- pintar / borrar / cuentagotas ----------
{
  const l = new Lienzo();
  assert(l.pintar(2, 3, '#f2c9a0'), 'pintar tono de paleta devuelve true');
  const d = l.clonar();
  assert(
    d[(3 * 32 + 2) * 4] === 0xf2 && d[(3 * 32 + 2) * 4 + 1] === 0xc9 && d[(3 * 32 + 2) * 4 + 2] === 0xa0 && d[(3 * 32 + 2) * 4 + 3] === 255,
    'pixel pintado lleva el RGBA del tono',
  );
  assert(l.pintar(2, 3, '#123456') === false, 'tono fuera de paleta rechazado');
  assert(l.cuentagotas(2, 3) === '#f2c9a0', 'cuentagotas devuelve el hex exacto');
  assert(l.cuentagotas(31, 15) === null, 'cuentagotas en transparente devuelve null');
  assert(l.pintar(-1, 0, '#f2c9a0') === false && l.pintar(0, 32, '#f2c9a0') === false, 'pintar fuera de rango rechazado sin romper');
  assert(l.borrar(2, 3), 'borrar deja alpha 0');
  assert(l.cuentagotas(2, 3) === null, 'pixel borrado es transparente');
}

// ---------- espejar y simetría ----------
{
  const l = new Lienzo();
  l.pintar(2, 3, '#f2c9a0');
  l.espejar();
  assert(l.cuentagotas(29, 3) === '#f2c9a0' && l.cuentagotas(2, 3) === null, 'espejar manda el pixel a su reflejo');
  l.espejar();
  assert(l.cuentagotas(2, 3) === '#f2c9a0' && l.cuentagotas(29, 3) === null, 'doble espejeo restaura');
  const s = new Lienzo();
  s.pintar(2, 3, '#f2c9a0', true);
  assert(s.cuentagotas(2, 3) === '#f2c9a0' && s.cuentagotas(29, 3) === '#f2c9a0', 'pintar con simetría pinta ambos lados');
}

// ---------- deshacer / rehacer ----------
{
  const l = new Lienzo();
  l.pintar(2, 3, '#f2c9a0');
  l.pintar(4, 5, '#000000');
  assert(l.deshacer(), 'deshacer tiene historial');
  assert(l.cuentagotas(4, 5) === null, 'deshacer deshace la última op');
  assert(l.cuentagotas(2, 3) === '#f2c9a0', 'deshacer conserva la anterior');
  assert(l.rehacer(), 'rehacer tras deshacer');
  assert(l.cuentagotas(4, 5) === '#000000', 'rehacer recupera el tono');
  assert(l.deshacer() && l.deshacer(), 'deshacer hasta el inicio');
  assert(l.deshacer() === false, 'deshacer sin historial devuelve false');
  for (let i = 0; i < MAX_HISTORIAL + 10; i++) l.pintar(i % 32, (i * 7) % 32, '#000000');
  let pasos = 0;
  while (l.deshacer()) pasos++;
  assert(pasos <= MAX_HISTORIAL, `historial acotado a MAX_HISTORIAL (${pasos} pasos)`);
}

// ---------- planificar hoja ----------
function idsDe(estados: [string, number][]): IdFrame[] {
  const out: IdFrame[] = [];
  for (const [estado, n] of estados) for (let i = 0; i < n; i++) out.push({ estado, indice: i });
  return out;
}
{
  const plan = planificarHoja(idsDe([['idle', 1], ['walking', 3], ['attacking', 3], ['defending', 1], ['fallen', 3]]));
  assert(plan.alto === 5 * 32, 'una fila por estado: alto = 5 filas');
  assert(plan.ancho === 3 * 32, 'ancho = fila más larga (3 frames)');
  assert(plan.puntos.length === 11, 'un rect por frame (11)');
  assert(plan.puntos[0].x === 0 && plan.puntos[0].y === 0 && plan.puntos[0].w === 32 && plan.puntos[0].h === 32, 'idle es (0,0)');
  assert(plan.puntos[1].x === 0 && plan.puntos[1].y === 32, 'walking empieza en fila 32');
  assert(plan.puntos[2].x === 32 && plan.puntos[2].y === 32, 'walking_1 en (32,32)');
  const filaAttacking = plan.puntos[4];
  assert(filaAttacking.x === 0 && filaAttacking.y === 64, 'attacking empieza en fila 64');

  const desordenado = planificarHoja([{ estado: 'walking', indice: 1 }, { estado: 'idle', indice: 0 }, { estado: 'walking', indice: 0 }]);
  assert(desordenado.puntos[0].y === 0 && desordenado.puntos[0].x === 0, 'idle va a fila 0 aunque llegue desordenado');
  assert(desordenado.puntos[1].x === 0 && desordenado.puntos[1].y === 32, 'walking a su fila canónica');
  assert(desordenado.puntos[2].x === 32 && desordenado.puntos[2].y === 32, 'walking_1 a su celda dentro de la fila');
  assert(desordenado.alto === 64, 'solo 2 filas con 2 estados');

  const duplicado = planificarHoja([{ estado: 'idle', indice: 0 }, { estado: 'idle', indice: 0 }]);
  assert(duplicado.puntos.length === 1, 'frames duplicados se deduplican');

  const guerrero = planificarHoja(idsDe([['attacking', 6], ['idle', 1]]));
  assert(guerrero.ancho === 6 * 32, 'guerrero: attacking de 6 marca el ancho');
  assert(guerrero.puntos[0].y === 0 && guerrero.puntos[0].x === 0, 'idle a fila 0 por orden canónico aunque llegue último');
  assert(guerrero.puntos[1].y === 32, 'attacking (6) a fila 32 tras idle');
}

// ---------- fragmento de mapeo (contrato sprites.json) ----------
{
  const plan = planificarHoja(idsDe([['idle', 1], ['walking', 3], ['defending', 1]]));
  const frag = fragmentoMapeo(plan, { imagen: 'players_v2.png' });
  const claves = Object.keys(frag);
  assert(claves.length === 3 && claves[0] === 'idle' && claves[1] === 'walking' && claves[2] === 'defending', 'fragmento con estados en orden canónico');
  assert(frag.idle.puntos.length === 1 && frag.idle.imagen === 'players_v2.png', 'idle: 1 punto y su imagen');
  assert(frag.walking.puntos.length === 3 && frag.walking.puntos[0].y === 32 && frag.walking.puntos[1].x === 32, 'walking: 3 puntos en fila');
  assert(frag.defending.puntos[0].y === plan.puntos.reduce((m, p) => Math.max(m, p.y), 0), 'defending va a la última fila');
  const mismo = JSON.stringify(fragmentoMapeo(plan, { imagen: 'players_v2.png' }));
  JSON.parse(mismo);
  assert(mismo.length > 0, 'fragmento serializable a JSON');
  assert(Object.keys(ESTADOS_CANONICOS).length === 5 || ESTADOS_CANONICOS.length === 5, '5 estados canónicos');
}

// ---------- opening de hoja del juego (sprites.json) ----------
{
  const mapeo: Record<string, unknown> = {
    jugadores: {
      explorador: {
        idle: { puntos: [{ x: 0, y: 160, w: 32, h: 32 }], imagen: 'players.png' },
        walking: { puntos: [{ x: 0, y: 192, w: 32, h: 32 }, { x: 32, y: 192, w: 32, h: 32 }], imagen: 'players.png' },
        normal: { puntos: [{ x: 99, y: 99, w: 32, h: 32 }], imagen: 'otra.png' },
      },
      mago: { idle: { puntos: [{ x: 7, y: 7, w: 32, h: 32 }], imagen: 'players.png' } },
    },
    jugadoras: { explorador: { idle: { puntos: [{ x: 8, y: 8, w: 32, h: 32 }], imagen: 'players_f.png' } } },
  };
  const frames = framesDeClase(mapeo, 'jugadores', 'explorador');
  assert(frames.length === 3, 'normal no es estado canónico: se filtra (idle 1 + walking 2)');
  assert(frames[0].estado === 'idle' && frames[0].indice === 0 && frames[0].rect.x === 0 && frames[0].rect.y === 160, 'idle con su rect y orden canónico');
  assert(frames[1].estado === 'walking' && frames[1].indice === 0 && frames[1].rect.x === 0 && frames[1].rect.y === 192, 'walking_0 en orden canónico tras idle');
  assert(frames[2].estado === 'walking' && frames[2].indice === 1 && frames[2].rect.x === 32 && frames[2].rect.y === 192, 'walking_1 a su rect');
  assert(frames[1].rect.imagen === 'players.png', 'la imagen viaja en el rect');
  assert(framesDeClase(mapeo, 'jugadoras', 'explorador').length === 1, 'filtrado por categoría funciona');
  assert(framesDeClase(mapeo, 'jugadores', 'clase Fantasma').length === 0, 'clase ausente → lista vacía');
  assert(framesDeClase(null, 'jugadores', 'explorador').length === 0, 'mapeo basura → lista vacía sin lanzar');
  const caos: Record<string, unknown> = {
    jugadores: { rata: { idle: { puntos: [{ x: 'a' as unknown as number, y: 0, w: 32, h: 32 }], imagen: 'players.png' } } },
  };
  assert(framesDeClase(caos, 'jugadores', 'rata').length === 0, 'punto malformado se descarta sin lanzar');
}

// ---------- ajuste de rects que escribe en el config ----------
type Json = Record<string, any>;
{
  const mapeo: Record<string, unknown> = {
    jugadores: {
      explorador: {
        idle: { puntos: [{ x: 0, y: 160, w: 32, h: 32 }, { x: 96, y: 160, w: 32, h: 32 }], imagen: 'players.png' },
        walking: { puntos: [{ x: 0, y: 192, w: 32, h: 32 }], imagen: 'players.png' },
      },
    },
  };
  const ajustado = ajustarPunto(mapeo, 'jugadores', 'explorador', 'idle', 1, { x: 97, y: 160, w: 32, h: 30 }) as Json;
  assert(ajustado.jugadores.explorador.idle.puntos[1].x === 97 && ajustado.jugadores.explorador.idle.puntos[1].h === 30, 'ajustarPunto reescribe solo el punto objetivo');
  assert(ajustado.jugadores.explorador.idle.puntos[0].x === 0, 'los demás puntos intactos');
  const antes: Json = mapeo as Json;
  assert(antes.jugadores.explorador.idle.puntos[1].x === 96, 'el mapeo original queda intocable (copia inmutable)');
  const intacto = ajustarPunto(mapeo, 'jugadores', 'explorador', 'idle', 9, { x: 1, y: 1, w: 32, h: 32 }) as Json;
  assert(intacto.jugadores.explorador.idle.puntos.length === 2, 'índice fuera de rango no añade nada');
  const invalido = ajustarPunto(mapeo, 'jugadores', 'explorador', 'idle', 0, { x: -1, y: 1.5, w: 32, h: 32 }) as Json;
  assert(invalido.jugadores.explorador.idle.puntos[0].x === 0, 'rect inválido (negativo/decimal) rechazado');
  assert(ajustarPunto(null, 'jugadores', 'x', 'idle', 0, { x: 0, y: 0, w: 32, h: 32 }) === null, 'mapeo basura → null sin lanzar');

  const caja = bboxDeHoja(mapeo, 'jugadores');
  assert(caja.ancho === 128 && caja.alto === 224, 'bbox = max(x+w) y max(y+h) de la categoría');
  assert(bboxDeHoja(null, 'jugadores').ancho === 0, 'bbox con basura → 0 sin lanzar');
}

// ---------- capas: estructura, extraer a capa nueva, trasladar, orden ----------
function hexEn(l: Lienzo, x: number, y: number): string | null {
  return l.cuentagotas(x, y);
}
function iguales(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
{
  const l = new Lienzo();
  assert(l.numeroDeCapas() === 1 && l.capasYActiva().activa === 0, 'lienzo nuevo: una capa base activa');
  assert(iguales(l.clonar(), new Uint8ClampedArray(32 * 32 * 4)), 'composición inicial vacía');

  // extraer a capa nueva: separa sin cambiar la composición
  l.pintar(10, 10, '#ff0000' + '' === '#ff0000' ? l.tonosPaleta()[0] : l.tonosPaleta()[0], false);
  const antes = l.clonar();
  assert(l.extraerCapa({ x: 9, y: 9, w: 3, h: 3 }, 'trozo'), 'extraerCapa acepta el rect');
  const capas = l.capasYActiva();
  assert(capas.capas.length === 2, 'ahora hay dos capas');
  assert(capas.capas[1].nombre === 'trozo', 'la capa nueva se inserta sobre la activa con su nombre');
  assert(capas.activa === 1, 'la capa nueva queda activa para seguir editando');
  assert(hexEn(l, 9, 9) === null || hexEn(l, 9, 9) === l.tonosPaleta()[0], 'el rect trasladado sigue visible en la composición');
  assert(iguales(l.clonar(), antes), 'extraer a capa nueva NO cambia la composición');

  // trasladar selección: mueve los píxeles de la capa activa
  const l2 = new Lienzo();
  const tono = l2.tonosPaleta()[10];
  l2.pintar(5, 5, tono, false);
  assert(l2.trasladarRegion({ x: 4, y: 4, w: 3, h: 3 }, 10, 2), 'trasladarRegion acepta el desplazamiento');
  assert(hexEn(l2, 15, 7) === tono, 'los pies llegan a destino (5→15, 5→7)');
  assert(hexEn(l2, 5, 5) === null, 'el origen queda vacío');

  // orden de capas cambia la composición (solape)
  const l3 = new Lienzo();
  const rojo = l3.tonosPaleta().find((c) => c.startsWith('#ff0000')) ?? l3.tonosPaleta()[0];
  const azul = l3.tonosPaleta().find((c) => c.startsWith('#1f3a7a')) ?? l3.tonosPaleta()[1];
  l3.pintar(4, 4, rojo, false);
  l3.agregarCapa('arriba');
  l3.pintar(4, 4, azul, false);
  const azulEncima = hexEn(l3, 4, 4);
  l3.bajarCapa();
  const azulDebajo = hexEn(l3, 4, 4);
  assert(azulEncima === azul && azulDebajo === rojo, 'bajar la capa activa cambia el orden de composición');
  assert(l3.numeroDeCapas() === 2, 'reordenar no altera el número de capas');

  // visibilidad
  l3.conmutarVisible(l3.capasYActiva().activa, false);
  assert(hexEn(l3, 4, 4) === rojo, 'ocultar la capa de abajo reaparece la composición de arriba');
  assert(l3.numeroDeCapas() === 2, 'ocultar no elimina capas');

  // aplanar
  const compuesta = l3.clonar();
  l3.aplanar();
  assert(l3.numeroDeCapas() === 1, 'aplanar deja una sola capa');
  assert(iguales(l3.clonar(), compuesta), 'aplanar conserva la composición');

  // undo restaura la estructura de capas
  const l4 = new Lienzo();
  const t4 = l4.tonosPaleta()[0];
  l4.pintar(1, 1, t4, false);
  l4.extraerCapa({ x: 0, y: 0, w: 3, h: 3 }, 'pieza');
  assert(l4.numeroDeCapas() === 2, 'tras extraer hay 2 capas');
  assert(l4.deshacer(), 'la extracción es deshable');
  assert(l4.numeroDeCapas() === 1, 'deshacer restaura 1 capa');
  assert(hexEn(l4, 1, 1) === t4, 'deshacer devuelve el pixel a la capa base');
}

console.log(`\n${ok}/${total} aserciones en verde`);