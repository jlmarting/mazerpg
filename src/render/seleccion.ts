/**
 * Selección del modo de render (2D clásico / 3D cenital).
 *
 * Precedencia: parámetro de URL > ajuste guardado > valor por defecto.
 * Si se pide 3D y el dispositivo no tiene WebGL2, se degrada a 2D con aviso:
 * nunca se rompe el arranque por falta de soporte.
 */

export type ModoRender = '2d' | '3d';

export const CLAVE_RENDER = 'mazerpg.render';

export interface AlmacenRender {
  getItem(clave: string): string | null;
  setItem?(clave: string, valor: string): void;
}

export type MotivoSeleccion =
  | 'url'
  | 'ajuste'
  | 'defecto'
  | 'valor-invalido'
  | 'sin-webgl2';

export interface SeleccionRender {
  modo: ModoRender;
  motivo: MotivoSeleccion;
}

function esModo(valor: unknown): valor is ModoRender {
  return valor === '2d' || valor === '3d';
}

/** Extrae el valor de `?render=` de una URL completa o de una query (`?a=b`). */
export function modoDesdeUrl(url: string): ModoRender | null {
  if (!url) return null;
  const indice = url.indexOf('?');
  if (indice < 0) return null;
  const query = url.slice(indice + 1);
  for (const par of query.split('&')) {
    const [clave, valor = ''] = par.split('=');
    if (clave === 'render') return esModo(valor) ? valor : null;
  }
  return null;
}

/** Valor guardado válido, `null` si no hay, y `'invalido'` si hay basura. */
function modoDesdeAlmacen(almacen: AlmacenRender | null): ModoRender | 'invalido' | null {
  if (!almacen) return null;
  let valor: string | null = null;
  try {
    valor = almacen.getItem(CLAVE_RENDER);
  } catch {
    return null;
  }
  if (valor === null) return null;
  return esModo(valor) ? valor : 'invalido';
}

export function resolverModoRender(
  almacen: AlmacenRender | null,
  url: string,
  tieneWebGL2: () => boolean,
  porDefecto: ModoRender = '2d',
): SeleccionRender {
  const deUrl = modoDesdeUrl(url);
  const deAlmacen = modoDesdeAlmacen(almacen);

  let modo: ModoRender;
  let motivo: MotivoSeleccion;

  if (deUrl) {
    modo = deUrl;
    motivo = 'url';
  } else if (esModo(deAlmacen)) {
    modo = deAlmacen;
    motivo = 'ajuste';
  } else if (deAlmacen === 'invalido') {
    modo = porDefecto;
    motivo = 'valor-invalido';
  } else {
    modo = porDefecto;
    motivo = 'defecto';
  }

  // La detección es perezosa: crear un contexto WebGL en el modo 2D ensucia la
  // consola y consume recursos en dispositivos que nunca lo van a usar.
  if (modo === '3d' && !tieneWebGL2()) {
    return { modo: '2d', motivo: 'sin-webgl2' };
  }
  return { modo, motivo };
}

/** ¿El navegador soporta WebGL2? Sin DOM (tests, SSR) siempre false. */
export function detectarWebGL2(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    return !!gl;
  } catch {
    return false;
  }
}

/** Persiste la preferencia; falla en silencio si el almacén no está disponible. */
export function guardarModoRender(almacen: AlmacenRender | null, modo: ModoRender): void {
  try {
    almacen?.setItem?.(CLAVE_RENDER, modo);
  } catch {
    // Cuota llena o almacén bloqueado: la preferencia simplemente no persiste.
  }
}
