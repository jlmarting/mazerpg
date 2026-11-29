/**
 * Resolución pura de la configuración de App Check.
 *
 * Sin site key válida no se activa (retrocompatible con dev/CI sin secret);
 * el debug token solo se propaga si llega como string no vacío.
 */

export interface AppCheckResuelto {
  siteKey: string;
  debugToken?: string;
}

/** Una site key vacía, ausente, placeholder o marcador sin sustituir no sirve. */
export function esSiteKeyValida(valor: unknown): boolean {
  if (typeof valor !== 'string') return false;
  const recortada = valor.trim();
  if (recortada === '') return false;
  if (recortada === 'API_KEY_PLACEHOLDER') return false;
  if (recortada.startsWith('__')) return false;
  return true;
}

/** Devuelve la configuración efectiva de App Check o `null` si no debe activarse. */
export function resolverAppCheck(config: unknown, debugToken: unknown): AppCheckResuelto | null {
  if (typeof config !== 'object' || config === null) return null;
  const siteKey = (config as Record<string, unknown>).appCheckSiteKey;
  if (!esSiteKeyValida(siteKey)) return null;

  const resuelto: AppCheckResuelto = { siteKey: (siteKey as string).trim() };
  if (typeof debugToken === 'string' && debugToken.trim() !== '') {
    resuelto.debugToken = debugToken.trim();
  }
  return resuelto;
}
