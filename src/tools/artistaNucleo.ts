import { PALETAS, ORIGEN_ZONA } from '../config/apariencia';
import { hexARgb, type ZonaAvatar } from '../core/avatarTintes';

/** Núcleo puro del editor pixelart (ronda 20261016a): sin DOM, sin red, testeable en node. */

export const ANCHO_FRAME = 32;
export const ALTO_FRAME = 32;

/** Historial acotado de deshacer/rehacer (snapshots de 32×32 RGBA = 4 KB c/u). */
export const MAX_HISTORIAL = 50;

/** Tonos estructurales que ninguna zona de tintes cubre (contorno y luz pura). */
const TONOS_EXTRA = ['#000000', '#ffffff'];

/**
 * Paleta de proyecto cerrada (spec §2): paletas cerradas por zona + tonos-origen
 * muestreados de los bases actuales + tonos estructurales. Sin color libre: lo
 * pintado queda siempre dentro de la paleta aceptable.
 */
export function paletaProyecto(): string[] {
  const orden: string[] = [];
  const vista = new Set<string>();
  const añadir = (hex: string): void => {
    const clave = hex.toLowerCase();
    if (!vista.has(clave)) {
      vista.add(clave);
      orden.push(clave);
    }
  };
  for (const zona of Object.keys(PALETAS) as ZonaAvatar[]) {
    for (const tono of PALETAS[zona]) añadir(tono);
  }
  for (const porClase of Object.values(ORIGEN_ZONA)) {
    for (const lista of Object.values(porClase)) {
      for (const tono of lista) añadir(tono);
    }
  }
  for (const tono of TONOS_EXTRA) añadir(tono);
  return orden;
}

const PALETA_SET = new Set(paletaProyecto());

function perteneceAPaleta(hex: string): boolean {
  return PALETA_SET.has(hex.toLowerCase());
}

function hexAHexMin(hex: string): string {
  return `#${hex.replace('#', '').toLowerCase()}`;
}

/** Identificador de frame: estado canónico + índice (`idle_0`, `walking_2`, …). */
export interface IdFrame {
  estado: string;
  indice: number;
}

/** Estados canónicos del contrato STRUCTOR (SpriteConfig.GameSpriteContract.jugadores.acciones). */
export const ESTADOS_CANONICOS: readonly string[] = ['idle', 'walking', 'attacking', 'defending', 'fallen'];

interface Pixel {
  x: number;
  y: number;
}

function enRango(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < ANCHO_FRAME && y >= 0 && y < ALTO_FRAME;
}

/**
 * Lienzo de pintura de un frame 32×32 con historial acotado.
 * `pintar`/`borrar` solo aceptan la paleta de proyecto; fuera de rango rechazan
 * sin romper. Toda operación es deshable/rehable.
 */
export class Lienzo {
  private datos: Uint8ClampedArray<ArrayBufferLike> = new Uint8ClampedArray(ANCHO_FRAME * ALTO_FRAME * 4);
  private readonly deshacerPila: Uint8ClampedArray<ArrayBufferLike>[] = [];
  private readonly rehacerPila: Uint8ClampedArray<ArrayBufferLike>[] = [];

  private snapshotPrevio(): void {
    this.deshacerPila.push(this.clonar());
    if (this.deshacerPila.length > MAX_HISTORIAL) this.deshacerPila.shift();
    this.rehacerPila.length = 0;
  }

  private escribir(x: number, y: number, rgba: [number, number, number, number]): void {
    const k = (y * ANCHO_FRAME + x) * 4;
    this.datos[k] = rgba[0];
    this.datos[k + 1] = rgba[1];
    this.datos[k + 2] = rgba[2];
    this.datos[k + 3] = rgba[3];
  }

  /** Pinta un pixel con un tono de la paleta de proyecto. Fuera de paleta/rango → false. */
  pintar(x: number, y: number, hex: string, simetria = false): boolean {
    if (!enRango(x, y) || !perteneceAPaleta(hex)) return false;
    this.snapshotPrevio();
    const [r, g, b] = hexARgb(hexAHexMin(hex));
    this.escribir(x, y, [r, g, b, 255]);
    if (simetria) this.escribir(ANCHO_FRAME - 1 - x, y, [r, g, b, 255]);
    return true;
  }

  /** Borra (alpha 0). Fuera de rango → false. */
  borrar(x: number, y: number, simetria = false): boolean {
    if (!enRango(x, y)) return false;
    this.snapshotPrevio();
    this.escribir(x, y, [0, 0, 0, 0]);
    if (simetria) this.escribir(ANCHO_FRAME - 1 - x, y, [0, 0, 0, 0]);
    return true;
  }

  /** Hex del pixel o null si es transparente (borrador). */
  cuentagotas(x: number, y: number): string | null {
    if (!enRango(x, y)) return null;
    const k = (y * ANCHO_FRAME + x) * 4;
    if (this.datos[k + 3] === 0) return null;
    const hex = (v: number): string => v.toString(16).padStart(2, '0');
    return `#${hex(this.datos[k])}${hex(this.datos[k + 1])}${hex(this.datos[k + 2])}`;
  }

  /** Espeja horizontalmente de extremo a extremo (pixel en x → 31-x). */
  espejar(): void {
    this.snapshotPrevio();
    for (let y = 0; y < ALTO_FRAME; y++) {
      for (let x = 0; x < ANCHO_FRAME / 2; x++) {
        const a = (y * ANCHO_FRAME + x) * 4;
        const b = (y * ANCHO_FRAME + (ANCHO_FRAME - 1 - x)) * 4;
        for (let c = 0; c < 4; c++) {
          const temp = this.datos[a + c];
          this.datos[a + c] = this.datos[b + c];
          this.datos[b + c] = temp;
        }
      }
    }
  }

  deshacer(): boolean {
    const previo = this.deshacerPila.pop();
    if (!previo) return false;
    this.rehacerPila.push(this.clonar());
    this.datos = previo;
    return true;
  }

  rehacer(): boolean {
    const siguiente = this.rehacerPila.pop();
    if (!siguiente) return false;
    this.deshacerPila.push(this.clonar());
    this.datos = siguiente;
    return true;
  }

  /** Vacia el historial (p. ej. al conmutar de frame: no queremos deshacer cruzando frames). */
  vaciarHistorial(): void {
    this.deshacerPila.length = 0;
    this.rehacerPila.length = 0;
  }

  clonar(): Uint8ClampedArray<ArrayBufferLike> {
    return new Uint8ClampedArray(this.datos);
  }

  /** Carga datos externos (import PNG, sesión guardada). Deshable como operación. */
  cargar(datos: Uint8ClampedArray<ArrayBufferLike>): void {
    this.snapshotPrevio();
    this.datos = new Uint8ClampedArray(datos);
  }
}

/** Plan determinista de hoja: una fila por estado, frames de izquierda a derecha. */
export interface PlanHoja {
  ancho: number;
  alto: number;
  filas: { estado: string; y: number; celdas: Pixel[] }[];
  puntos: { x: number; y: number; w: number; h: number }[];
}

/**
 * Ordena los frames por fila canónica (estados de `ESTADOS_CANONICOS`; los
 * desconocidos se añaden al final en orden de aparición) y celda secuencial.
 * Deduplica (estado, índice) exactos. Determinista ante entradas desordenadas.
 */
export function planificarHoja(frames: IdFrame[]): PlanHoja {
  const porEstado = new Map<string, number[]>();
  const ordenAparicion: string[] = [];
  const vistos = new Set<string>();
  for (const f of frames) {
    if (typeof f.estado !== 'string' || !Number.isInteger(f.indice) || f.indice < 0) continue;
    if (!vistos.has(f.estado)) {
      vistos.add(f.estado);
      ordenAparicion.push(f.estado);
    }
    const lista = porEstado.get(f.estado) ?? [];
    if (!lista.includes(f.indice)) lista.push(f.indice);
    porEstado.set(f.estado, lista);
  }
  const conocidos = ESTADOS_CANONICOS.filter((e) => porEstado.has(e));
  const desconocidos = ordenAparicion.filter((e) => !ESTADOS_CANONICOS.includes(e));
  const ordenEstados = [...conocidos, ...desconocidos];

  const filas: PlanHoja['filas'] = [];
  const puntos: PlanHoja['puntos'] = [];
  let maxCeldas = 0;
  for (let fila = 0; fila < ordenEstados.length; fila++) {
    const estado = ordenEstados[fila];
    const y = fila * ALTO_FRAME;
    const indices = (porEstado.get(estado) ?? []).sort((a, b) => a - b);
    const celdas: Pixel[] = indices.map((_, i) => ({ x: i * ANCHO_FRAME, y }));
    for (const celda of celdas) puntos.push({ x: celda.x, y: celda.y, w: ANCHO_FRAME, h: ALTO_FRAME });
    filas.push({ estado, y, celdas });
    if (celdas.length > maxCeldas) maxCeldas = celdas.length;
  }
  return {
    ancho: maxCeldas * ANCHO_FRAME,
    alto: ordenEstados.length * ALTO_FRAME,
    filas,
    puntos,
  };
}

/** Fragmento de mapeo compatible con `sprites.json` (categoria→clase→estado → {puntos, imagen}). */
export type FragmentoMapeo = Record<string, { puntos: PlanHoja['puntos']; imagen: string }>;

export function fragmentoMapeo(plan: PlanHoja, opciones: { imagen: string }): FragmentoMapeo {
  const frag: FragmentoMapeo = {};
  for (const fila of plan.filas) {
    frag[fila.estado] = {
      puntos: fila.celdas.map((c) => ({ x: c.x, y: c.y, w: ANCHO_FRAME, h: ALTO_FRAME })),
      imagen: opciones.imagen,
    };
  }
  return frag;
}

/** Frame de una hoja mapeada en `sprites.json`: estado, índice y rect en la hoja. */
export interface FrameHoja {
  estado: string;
  indice: number;
  rect: { x: number; y: number; w: number; h: number; imagen: string };
}

/**
 * Lista los frames mapeados de una clase (`categorias.jugadores`/`jugadoras` en
 * `SpriteConfig.mapeo`). Solo estados canónicos (los auxiliares tipo `normal` se
 * filtran). Datos malformados se descartan sin lanzar; orden canónico determinista.
 */
export function framesDeClase(mapeo: unknown, categoria: string, clase: string): FrameHoja[] {
  const fuera: FrameHoja[] = [];
  if (typeof mapeo !== 'object' || mapeo === null) return fuera;
  const categorias = mapeo as Record<string, unknown>;
  const clases = categorias[categoria];
  if (typeof clases !== 'object' || clases === null) return fuera;
  const estados = (clases as Record<string, unknown>)[clase];
  if (typeof estados !== 'object' || estados === null) return fuera;
  for (const [estado, info] of Object.entries(estados as Record<string, unknown>)) {
    if (!ESTADOS_CANONICOS.includes(estado)) continue;
    const doc = info as { puntos?: unknown; imagen?: unknown };
    if (!Array.isArray(doc.puntos)) continue;
    const imagen = typeof doc.imagen === 'string' ? doc.imagen : '';
    doc.puntos.forEach((p, i) => {
      const r = p as Record<string, unknown>;
      if (typeof r.x !== 'number' || typeof r.y !== 'number' || typeof r.w !== 'number' || typeof r.h !== 'number') return;
      fuera.push({ estado, indice: i, rect: { x: r.x, y: r.y, w: r.w, h: r.h, imagen } });
    });
  }
  fuera.sort((a, b) =>
    ESTADOS_CANONICOS.indexOf(a.estado) - ESTADOS_CANONICOS.indexOf(b.estado) || a.indice - b.indice);
  return fuera;
}

/** Rect de hoja sin metadatos (para ajustes visuales de mapeo). */
export interface RectHoja {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Reescribe un punto del mapeo (`mapeo[categoria][clase][estado].puntos[i]`)
 * devolviendo una copia inmutable; el original queda intacto. Rect inválido
 * (no entero, w/h ≤ 0 o coordenada negativa) o ruta ausente → mapeo sin cambios.
 * Devuelve null si el mapeo no es objeto (sin lanzar).
 */
export function ajustarPunto(mapeo: unknown, categoria: string, clase: string, estado: string, indice: number, rect: RectHoja): unknown {
  if (typeof mapeo !== 'object' || mapeo === null) return null;
  const valido = Number.isInteger(rect.x) && Number.isInteger(rect.y) && Number.isInteger(rect.w) && Number.isInteger(rect.h)
    && rect.w > 0 && rect.h > 0 && rect.x >= 0 && rect.y >= 0;
  if (!valido) return mapeo;
  const copia = structuredClone(mapeo as Record<string, unknown>);
  let doc: unknown = copia[categoria];
  if (typeof doc !== 'object' || doc === null) return copia;
  doc = (doc as Record<string, unknown>)[clase];
  if (typeof doc !== 'object' || doc === null) return copia;
  doc = (doc as Record<string, unknown>)[estado];
  if (typeof doc !== 'object' || doc === null) return copia;
  const puntos = (doc as Record<string, unknown>).puntos;
  if (!Array.isArray(puntos) || indice < 0 || indice >= puntos.length) return copia;
  const p = puntos[indice] as Record<string, unknown>;
  if (typeof p.x !== 'number' || typeof p.y !== 'number' || typeof p.w !== 'number' || typeof p.h !== 'number') return copia;
  p.x = rect.x;
  p.y = rect.y;
  p.w = rect.w;
  p.h = rect.h;
  return copia;
}

/** Dimensiones del lienzo de vista de hoja: max(x+w) y max(y+h) sobre toda la categoría. */
export function bboxDeHoja(mapeo: unknown, categoria: string): { ancho: number; alto: number } {
  let ancho = 0;
  let alto = 0;
  if (typeof mapeo !== 'object' || mapeo === null) return { ancho, alto };
  const clases = (mapeo as Record<string, unknown>)[categoria];
  if (typeof clases !== 'object' || clases === null) return { ancho, alto };
  for (const estados of Object.values(clases as Record<string, unknown>)) {
    if (typeof estados !== 'object' || estados === null) continue;
    for (const info of Object.values(estados as Record<string, unknown>)) {
      const puntos = (info as Record<string, unknown>)?.puntos;
      if (!Array.isArray(puntos)) continue;
      for (const p of puntos) {
        const r = p as Record<string, unknown>;
        if (typeof r.x !== 'number' || typeof r.y !== 'number' || typeof r.w !== 'number' || typeof r.h !== 'number') continue;
        if (r.x + r.w > ancho) ancho = r.x + r.w;
        if (r.y + r.h > alto) alto = r.y + r.h;
      }
    }
  }
  return { ancho, alto };
}