/**
 * Cámara de la aventura: primera persona y tercera persona con spring arm.
 *
 * Convención de ángulos: `yaw = 0` mira a +Z; `yaw = π/2` mira a +X (este).
 * La dirección de vista es `(sin yaw · cos pitch, sin pitch, cos yaw · cos pitch)`.
 *
 * En tercera persona la cámara se coloca detrás del pecho y se acerca si un
 * muro se interpone (DDA sobre la rejilla, sin `Raycaster` de malla). El
 * autoalineado solo actúa cuando el jugador se mueve y el ratón lleva quieto
 * más de `TIEMPO_AUTO`.
 */
import type { Laberinto } from './laberinto';
import type { Posicion } from './jugador';

export type ModoCamara = 'primera' | 'tercera';

export const ALTURA_OJO = 0.8;
export const ALTURA_PECHO = 0.58;
export const ELEVACION_TERCERA = 0.36;
export const HOMBRO = 0.2;
export const LATERAL_CERCANO = 0;
export const ALTURA_TECHO = 1.3; // coincide con ALTO_MURO_AVENTURA
export const MARGEN_TECHO = 0.12;
export const ALTURA_NARIZ = 0.78;
/** Lejos, medio y nariz. La rueda cambia de nivel en tercera persona. */
export const ZOOM_DISTANCIAS: readonly [number, number, number] = [2.2, 1.1, 0.06];
export type NivelZoom = 0 | 1 | 2;
export const DIST_BASE = ZOOM_DISTANCIAS[0];
/** Mínimo absoluto para no quedar en el pecho del avatar. */
export const DIST_MIN = 0.05;
export const MARGEN_MURO = 0.18;
export const PITCH_MAX = (85 * Math.PI) / 180;
export const TIEMPO_AUTO = 0.9;
export const VEL_AUTO = 1.2;
export const FOV_PRIMERA = 75;
export const FOV_TERCERA = 65;
export const TRANSICION = 0.25;

export interface EstadoCamara {
  modo: ModoCamara;
  yaw: number;
  pitch: number;
  /** 0 lejos, 1 medio, 2 nariz. Solo se usa en tercera persona. */
  zoom: NivelZoom;
  /** Distancia efectiva del último fotograma (para depuración y transición). */
  distancia: number;
  /** Segundos desde el último movimiento de ratón. */
  desdeRaton: number;
}

export interface VistaCamara {
  posicion: { x: number; y: number; z: number };
  mira: { x: number; y: number; z: number };
}

export function normalizarAngulo(angulo: number): number {
  let a = angulo;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function acotarPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return 0;
  return Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch));
}

export function crearEstadoCamara(): EstadoCamara {
  return {
    modo: 'primera',
    yaw: Math.PI / 2,
    pitch: 0,
    zoom: 1,
    distancia: ZOOM_DISTANCIAS[1],
    desdeRaton: 0,
  };
}

export function mirar(cam: EstadoCamara, dx: number, dy: number, sensibilidad: number): void {
  const s = Number.isFinite(sensibilidad) && sensibilidad > 0 ? sensibilidad : 1;
  cam.yaw = normalizarAngulo(cam.yaw - dx * s);
  cam.pitch = acotarPitch(cam.pitch - dy * s);
  cam.desdeRaton = 0;
}

export function alternarModo(cam: EstadoCamara): void {
  cam.modo = cam.modo === 'primera' ? 'tercera' : 'primera';
  cam.desdeRaton = 0;
}

/** Rueda: hacia arriba (delta negativo) acerca; hacia abajo aleja. */
export function cambiarZoom(cam: EstadoCamara, delta: number): void {
  if (!Number.isFinite(delta) || delta === 0) return;
  const paso = delta < 0 ? 1 : -1;
  cam.zoom = Math.max(0, Math.min(2, cam.zoom + paso)) as NivelZoom;
}

export function direccionDeVista(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const cos = Math.cos(pitch);
  return { x: Math.sin(yaw) * cos, y: Math.sin(pitch), z: Math.cos(yaw) * cos };
}

/**
 * Distancia hasta el primer muro en la dirección `(dx, dz)` (DDA de Amanatides
 * y Woo). Devuelve `max` si no hay muro antes. El borde de la rejilla cuenta
 * como muro.
 */
export function distanciaAMuro(
  lab: Laberinto,
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  max: number,
): number {
  const longitud = Math.hypot(dx, dz);
  if (!(longitud > 0) || max <= 0) return Math.max(0, max);

  const nx = dx / longitud;
  const nz = dz / longitud;
  let mapaX = Math.floor(ox);
  let mapaZ = Math.floor(oz);

  const deltaX = nx === 0 ? Infinity : Math.abs(1 / nx);
  const deltaZ = nz === 0 ? Infinity : Math.abs(1 / nz);
  const pasoX = nx < 0 ? -1 : 1;
  const pasoZ = nz < 0 ? -1 : 1;
  let ladoX = nx === 0 ? Infinity : nx < 0 ? (ox - mapaX) * deltaX : (mapaX + 1 - ox) * deltaX;
  let ladoZ = nz === 0 ? Infinity : nz < 0 ? (oz - mapaZ) * deltaZ : (mapaZ + 1 - oz) * deltaZ;

  let distancia = 0;
  for (let i = 0; i < 4096; i++) {
    if (ladoX < ladoZ) {
      distancia = ladoX;
      mapaX += pasoX;
      ladoX += deltaX;
    } else {
      distancia = ladoZ;
      mapaZ += pasoZ;
      ladoZ += deltaZ;
    }

    if (distancia > max) return max;

    const fuera = mapaX < 0 || mapaZ < 0 || mapaX >= lab.columnas || mapaZ >= lab.filas;
    if (fuera || !lab.celdas[mapaZ][mapaX].esTransitable) {
      return Math.max(0, Math.min(max, distancia - MARGEN_MURO));
    }
  }
  return max;
}

export function actualizarCamara(
  cam: EstadoCamara,
  objetivo: Posicion,
  rumbo: number,
  dt: number,
  lab: Laberinto,
  moviendose = false,
): VistaCamara {
  cam.desdeRaton += Math.max(0, dt);

  if (cam.modo === 'tercera' && moviendose && cam.desdeRaton >= TIEMPO_AUTO) {
    const diferencia = normalizarAngulo(rumbo - cam.yaw);
    const paso = VEL_AUTO * Math.max(0, dt);
    cam.yaw = normalizarAngulo(cam.yaw + Math.max(-paso, Math.min(paso, diferencia)));
  }

  const direccion = direccionDeVista(cam.yaw, cam.pitch);

  if (cam.modo === 'primera') {
    const posicion = { x: objetivo.x, y: ALTURA_OJO, z: objetivo.z };
    cam.distancia = 0;
    return {
      posicion,
      mira: {
        x: posicion.x + direccion.x,
        y: posicion.y + direccion.y,
        z: posicion.z + direccion.z,
      },
    };
  }

  const derechaX = Math.cos(cam.yaw);
  const derechaZ = -Math.sin(cam.yaw);
  const pecho = { x: objetivo.x, y: ALTURA_PECHO, z: objetivo.z };

  // Nivel nariz: la cámara está en la punta de la nariz y el ratón mueve la
  // cabeza. Es «casi primera persona»; el avatar se oculta y se ven las manos.
  if (cam.zoom === 2) {
    const posicion = { x: objetivo.x, y: ALTURA_NARIZ, z: objetivo.z };
    cam.distancia = ZOOM_DISTANCIAS[2];
    return {
      posicion,
      mira: {
        x: posicion.x + direccion.x,
        y: posicion.y + direccion.y,
        z: posicion.z + direccion.z,
      },
    };
  }

  const objetivoDistancia = ZOOM_DISTANCIAS[cam.zoom];
  // El rayo de colisión va del pecho hacia atrás, en horizontal.
  const haciaAtrasX = -Math.sin(cam.yaw);
  const haciaAtrasZ = -Math.cos(cam.yaw);
  const horizontalDeseada = objetivoDistancia * Math.cos(cam.pitch);
  const choque = distanciaAMuro(lab, pecho.x, pecho.z, haciaAtrasX, haciaAtrasZ, Math.max(0.01, horizontalDeseada));
  const cosPitch = Math.max(0.05, Math.cos(cam.pitch));
  // El choque manda: la cámara se pega al muro en vez de entrar en la roca.
  const distancia = Math.min(objetivoDistancia, Math.max(DIST_MIN, choque / cosPitch));
  cam.distancia = distancia;

  // Con el spring arm pegado (pasillos de una celda), la cámara se desplaza al
  // hombro para no mirar la nuca: el avatar queda a un lado y el pasillo libre.
  const lateral = distancia < 1 ? LATERAL_CERCANO : 0;
  const posicion = {
    x: pecho.x - direccion.x * distancia + derechaX * lateral,
    y: pecho.y - direccion.y * distancia + ELEVACION_TERCERA + Math.max(0, (1.2 - distancia) / 1.2) * 0.35,
    z: pecho.z - direccion.z * distancia + derechaZ * lateral,
  };
  // El techo manda: la cámara nunca puede quedar por encima de la losa.
  posicion.y = Math.min(posicion.y, ALTURA_TECHO - MARGEN_TECHO);

  // La mirada va por delante del avatar, no a su nuca: así la cámara ve el
  // pasillo por encima de la cabeza incluso cuando el spring arm está pegado.
  const mira = {
    x: pecho.x + direccion.x * 1.8 + derechaX * (HOMBRO + lateral * 0.4),
    y: pecho.y + 0.05,
    z: pecho.z + direccion.z * 1.8 + derechaZ * (HOMBRO + lateral * 0.4),
  };

  return { posicion, mira };
}
