/**
 * Modelo de niebla del modo 3D (mapa mental).
 *
 * `ultimoAvistamiento` dice cuándo se vio una celda por última vez; `visitada`
 * recuerda si alguna vez se pisó. Resultado:
 *   - nunca vista            → opacidad `noVisto` (por defecto 1: negro)
 *   - vista hace < 50 ms     → 0 (limpia)
 *   - vista hace un rato     → transición hasta `recordado` (penumbra)
 *   - explorada y olvidada   → `recordado` para siempre
 *
 * El 2D mantiene su modelo de antorcha; esto solo lo consume `Renderer3D`.
 */
import type { Celda } from '../world/Celda';
import type { Ambiente } from '../world/ambiente';

export interface AjustesNiebla {
  /** Opacidad de celdas nunca vistas (1 = negro total, 0 = transparente). */
  noVisto: number;
  /** Opacidad de celdas exploradas pero fuera de visión (penumbra). */
  recordado: number;
  /** Bordes suaves: filtro lineal en la textura de niebla. */
  suave: boolean;
}

export const CLAVE_NIEBLA = 'mazerpg.niebla';

export const NIEBLA_DEFECTO: AjustesNiebla = {
  // 1 dejaba el suelo sin explorar en negro puro: se leia como un agujero y
  // parecia que la luz no te acompañaba. A 0,55 lo no visto queda en penumbra
  // (se intuye el trazado) y la linterna sí se nota al caminar.
  noVisto: 0.55,
  recordado: 0.42,
  suave: true,
};

function acotar(valor: unknown, defecto: number): number {
  return typeof valor === 'number' && Number.isFinite(valor)
    ? Math.min(1, Math.max(0, valor))
    : defecto;
}

export function normalizarAjustesNiebla(parcial: Partial<AjustesNiebla> | null | undefined): AjustesNiebla {
  return {
    noVisto: acotar(parcial?.noVisto, NIEBLA_DEFECTO.noVisto),
    recordado: acotar(parcial?.recordado, NIEBLA_DEFECTO.recordado),
    suave: typeof parcial?.suave === 'boolean' ? parcial.suave : NIEBLA_DEFECTO.suave,
  };
}

export interface AlmacenNiebla {
  getItem(clave: string): string | null;
  setItem?(clave: string, valor: string): void;
}

/** Lee los ajustes persistidos; JSON corrupto o ausente → valores por defecto. */
export function leerAjustesNiebla(almacen: AlmacenNiebla | null): AjustesNiebla {
  if (!almacen) return { ...NIEBLA_DEFECTO };
  try {
    const bruto = almacen.getItem(CLAVE_NIEBLA);
    if (!bruto) return { ...NIEBLA_DEFECTO };
    const datos = JSON.parse(bruto) as Partial<AjustesNiebla>;
    return normalizarAjustesNiebla(datos);
  } catch {
    return { ...NIEBLA_DEFECTO };
  }
}

export function guardarAjustesNiebla(almacen: AlmacenNiebla | null, ajustes: AjustesNiebla): void {
  try {
    almacen?.setItem?.(CLAVE_NIEBLA, JSON.stringify(normalizarAjustesNiebla(ajustes)));
  } catch {
    // Sin persistencia: los ajustes duran la sesión.
  }
}

/**
 * Opacidad 0 (limpia) … 1 (negra) de una celda en el modo 3D.
 * `ahora` se inyecta para poder testear el desvanecimiento.
 */
export function opacidadNiebla3D(
  celda: Celda,
  ahora: number,
  fadeMs: number,
  ambiente: Ambiente,
  ajustes: AjustesNiebla = NIEBLA_DEFECTO,
): number {
  if (ambiente === 'exterior') return 0;

  const nuncaVista = celda.ultimoAvistamiento === 0 && !celda.visitada;
  if (nuncaVista) return ajustes.noVisto;

  const desde = celda.ultimoAvistamiento > 0 ? ahora - celda.ultimoAvistamiento : Number.POSITIVE_INFINITY;
  if (desde < 50) return 0;

  const t = Math.min(1, desde / Math.max(1, fadeMs));
  return ajustes.recordado * t;
}
