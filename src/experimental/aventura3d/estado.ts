/**
 * Estado de la partida: cronómetro, récord local y opciones de URL.
 *
 * Es lógica pura (sin DOM ni three) para poder probarla sin navegador. El
 * cronómetro empieza en `listo`, arranca con el primer movimiento, se pausa
 * al perder el ratón y se detiene una sola vez al llegar a la salida.
 */

export type FaseJuego = 'cargando' | 'personalizando' | 'jugando' | 'pausa' | 'victoria';
export type FaseCronometro = 'listo' | 'corriendo' | 'pausado' | 'detenido';

export interface Cronometro {
  fase: FaseCronometro;
  ms: number;
}

export interface OpcionesUrl {
  semilla: number;
  tamano: number;
}

const CLAVE_RECORD = 'mazerpg.aventura3d.record';
const TAMANO_MINIMO = 15;
const TAMANO_MAXIMO = 31;

export function nuevoCronometro(): Cronometro {
  return { fase: 'listo', ms: 0 };
}

export function arrancarCronometro(cronometro: Cronometro): void {
  if (cronometro.fase === 'listo') cronometro.fase = 'corriendo';
}

export function pausarCronometro(cronometro: Cronometro): void {
  if (cronometro.fase === 'corriendo') cronometro.fase = 'pausado';
}

export function reanudarCronometro(cronometro: Cronometro): void {
  if (cronometro.fase === 'pausado') cronometro.fase = 'corriendo';
}

export function detenerCronometro(cronometro: Cronometro): void {
  if (cronometro.fase !== 'detenido') cronometro.fase = 'detenido';
}

export function avanzarCronometro(cronometro: Cronometro, dtMs: number): void {
  if (cronometro.fase !== 'corriendo') return;
  if (!Number.isFinite(dtMs) || dtMs <= 0) return;
  cronometro.ms += dtMs;
}

export function formatearTiempo(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const minutos = Math.floor(total / 60000);
  const segundos = Math.floor((total % 60000) / 1000);
  const centesimas = Math.floor((total % 1000) / 10);
  const dos = (n: number): string => String(n).padStart(2, '0');
  return `${dos(minutos)}:${dos(segundos)}.${dos(centesimas)}`;
}

function claveRecord(tamano: number): string {
  return `${CLAVE_RECORD}.${tamano}`;
}

export function leerRecord(
  almacen: Pick<Storage, 'getItem'>,
  tamano: number,
): number | null {
  try {
    const crudo = almacen.getItem(claveRecord(tamano));
    if (crudo === null) return null;
    const valor = Number(crudo);
    return Number.isFinite(valor) && valor >= 0 ? valor : null;
  } catch {
    return null;
  }
}

/** Guarda el tiempo si mejora el récord del tamaño. Devuelve true si lo mejora. */
export function guardarRecord(
  almacen: Pick<Storage, 'getItem' | 'setItem'>,
  ms: number,
  tamano: number,
): boolean {
  if (!Number.isFinite(ms) || ms <= 0) return false;
  const anterior = leerRecord(almacen, tamano);
  if (anterior !== null && anterior <= ms) return false;
  try {
    almacen.setItem(claveRecord(tamano), String(Math.round(ms)));
    return true;
  } catch {
    return false;
  }
}

export function leerOpcionesDeUrl(busqueda: string): OpcionesUrl {
  const parametros = new URLSearchParams(busqueda.startsWith('?') ? busqueda.slice(1) : busqueda);

  const semillaCruda = parametros.get('seed');
  const semillaNumero = Number(semillaCruda);
  const semilla =
    semillaCruda !== null && Number.isFinite(semillaNumero)
      ? semillaNumero >>> 0
      : (Math.random() * 0x100000000) >>> 0;

  let tamano = Math.floor(Number(parametros.get('size')));
  if (!Number.isFinite(tamano)) tamano = TAMANO_MINIMO;
  tamano = Math.max(TAMANO_MINIMO, Math.min(TAMANO_MAXIMO, tamano));
  if (tamano % 2 === 0) tamano += 1;

  return { semilla, tamano };
}
