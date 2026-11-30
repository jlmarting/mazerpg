/**
 * Preferencias locales de avatares personalizados.
 *
 * `ver` controla si el observador pinta sprites custom ajenos (default off).
 * `ocultos` es la lista de playerIds ocultos; `reportar` oculta y deja una
 * constancia local (sin backend).
 */

const CLAVE_VER = 'mazerpg.verAvataresCustom';
const CLAVE_OCULTOS = 'mazerpg.avataresOcultos';
const CLAVE_REPORTES = 'mazerpg.reportesAvatar';

export interface ReporteAvatar {
  id: string;
  sala: string | null;
  fecha: number;
}

function leer(clave: string): string | null {
  try { return localStorage.getItem(clave); } catch { return null; }
}

function escribir(clave: string, valor: string): void {
  try { localStorage.setItem(clave, valor); } catch { /* almacenamiento bloqueado */ }
}

export function verCustom(): boolean {
  return leer(CLAVE_VER) === '1';
}

export function setVerCustom(activo: boolean): void {
  escribir(CLAVE_VER, activo ? '1' : '0');
}

export function ocultos(): Set<string> {
  const bruto = leer(CLAVE_OCULTOS);
  if (!bruto) return new Set();
  try {
    const lista = JSON.parse(bruto);
    return new Set(Array.isArray(lista) ? lista.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function estaOculto(id: string): boolean {
  return ocultos().has(id);
}

export function ocultar(id: string): void {
  if (!id) return;
  const lista = ocultos();
  lista.add(id);
  escribir(CLAVE_OCULTOS, JSON.stringify([...lista]));
}

export function reportar(id: string, sala: string | null): void {
  if (!id) return;
  ocultar(id);
  const reportes = reportesAvatar();
  reportes.push({ id, sala, fecha: Date.now() });
  escribir(CLAVE_REPORTES, JSON.stringify(reportes.slice(-50)));
  console.warn(`Avatar reportado localmente: ${id} (${sala ?? 'sin sala'})`);
}

export function reportesAvatar(): ReporteAvatar[] {
  const bruto = leer(CLAVE_REPORTES);
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto);
    if (!Array.isArray(lista)) return [];
    return lista.filter((r): r is ReporteAvatar =>
      typeof r === 'object' && r !== null && typeof r.id === 'string' &&
      (typeof r.sala === 'string' || r.sala === null) && typeof r.fecha === 'number');
  } catch {
    return [];
  }
}
