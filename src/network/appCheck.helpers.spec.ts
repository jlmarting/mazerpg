import { esSiteKeyValida, resolverAppCheck } from './appCheck';

/**
 * T1 (ronda 20261129c) — resolución pura de App Check: sin site key válida no
 * se activa (retrocompatible); el debug token solo se propaga si es un string
 * no vacío. Rojo antes de implementar `appCheck.ts`.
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

function main(): void {
  assert(!esSiteKeyValida(undefined), 'sin site key no es válida');
  assert(!esSiteKeyValida(null), 'null no es válida');
  assert(!esSiteKeyValida(''), 'cadena vacía no es válida');
  assert(!esSiteKeyValida('   '), 'solo espacios no es válida');
  assert(!esSiteKeyValida('API_KEY_PLACEHOLDER'), 'el placeholder del repo no es válido');
  assert(!esSiteKeyValida('__FIREBASE_APPCHECK_SITE_KEY__'), 'un marcador sin sustituir no es válido');
  assert(!esSiteKeyValida(123), 'un número no es válido');
  assert(esSiteKeyValida('6Lc-real-site-key'), 'una site key real sí es válida');
  assert(esSiteKeyValida('  6Lc-real-site-key  '), 'una site key con espacios se acepta y se recorta');

  assert(resolverAppCheck(null, undefined) === null, 'config nula no resuelve');
  assert(resolverAppCheck({}, undefined) === null, 'config sin site key no resuelve');
  assert(resolverAppCheck({ appCheckSiteKey: '__FIREBASE_APPCHECK_SITE_KEY__' }, undefined) === null, 'config con marcador no resuelve');

  const sinDebug = resolverAppCheck({ appCheckSiteKey: '6Lc-real-site-key' }, undefined);
  assert(sinDebug !== null && sinDebug.siteKey === '6Lc-real-site-key', 'config válida resuelve la site key');
  assert(sinDebug !== null && sinDebug.debugToken === undefined, 'sin debug token no se propaga');

  const conDebug = resolverAppCheck({ appCheckSiteKey: '6Lc-real-site-key' }, 'debug-token-fijo');
  assert(conDebug !== null && conDebug.debugToken === 'debug-token-fijo', 'el debug token string se propaga');

  const debugVacio = resolverAppCheck({ appCheckSiteKey: '6Lc-real-site-key' }, '   ');
  assert(debugVacio !== null && debugVacio.debugToken === undefined, 'un debug token vacío se ignora');

  const debugNoString = resolverAppCheck({ appCheckSiteKey: '6Lc-real-site-key' }, true);
  assert(debugNoString !== null && debugNoString.debugToken === undefined, 'un debug token no string se ignora');

  console.log(`\n${ok}/${total} asserts OK`);
}

main();
