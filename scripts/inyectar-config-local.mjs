// Inyector local de config Firebase sobre dist/index.html (uso del mando, no commit).
// Lee el snippet de config fuera del repo, sustituye los marcadores __FIREBASE_*__
// que CI inyecta con los Secret, y sirve para probar multijugador Firebase en local.
// NUNCA imprime valores: solo nombres y conteo.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rutaConfig = process.argv[2] ?? resolve(raiz, '..', 'config.txt');
const rutaIndex = resolve(raiz, 'dist', 'index.html');

const crudo = readFileSync(rutaConfig, 'utf8');
const valores = {};
for (const linea of crudo.split('\n')) {
  const m = linea.match(/^\s*(apiKey|authDomain|projectId|storageBucket|messagingSenderId|appId|appCheckSiteKey|appCheckDebugToken)\s*:\s*['"]([^'"]*)['"]/);
  if (m) valores[m[1]] = m[2];
}
const faltan = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'].filter((k) => !valores[k]);
if (faltan.length > 0) {
  console.error(`Faltan campos en ${rutaConfig}: ${faltan.join(', ')} — nada sustituido.`);
  process.exit(1);
}

let html = readFileSync(rutaIndex, 'utf8');
const mapa = {
  __FIREBASE_API_KEY__: valores.apiKey,
  __FIREBASE_AUTH_DOMAIN__: valores.authDomain,
  __FIREBASE_PROJECT_ID__: valores.projectId,
  __FIREBASE_MESSAGING_SENDER_ID__: valores.messagingSenderId,
  __FIREBASE_APP_ID__: valores.appId,
};
if (valores.appCheckSiteKey) mapa.__FIREBASE_APPCHECK_SITE_KEY__ = valores.appCheckSiteKey;

let sustituidos = 0;
for (const [marcador, valor] of Object.entries(mapa)) {
  if (!html.includes(marcador)) continue;
  html = html.split(marcador).join(valor);
  sustituidos++;
}

// Debug token local: solo si config.txt lo trae; nunca en CI/producción.
const lineaDebug = '// __FIREBASE_APPCHECK_DEBUG__ (scripts/inyectar-config-local.mjs lo sustituye en local)';
if (valores.appCheckDebugToken) {
  if (!html.includes(lineaDebug)) {
    console.error('No se encontró la línea de debug de App Check en dist/index.html — build viejo.');
    process.exit(1);
  }
  html = html.replace(lineaDebug, `window.FIREBASE_APPCHECK_DEBUG_TOKEN = ${JSON.stringify(valores.appCheckDebugToken)};`);
}

const marcadoresBase = ['__FIREBASE_API_KEY__', '__FIREBASE_AUTH_DOMAIN__', '__FIREBASE_PROJECT_ID__', '__FIREBASE_MESSAGING_SENDER_ID__', '__FIREBASE_APP_ID__'];
if (marcadoresBase.some((m) => html.includes(m))) {
  console.error('Quedan marcadores base sin sustituir — revisa config.txt.');
  process.exit(1);
}
writeFileSync(rutaIndex, html);
console.log(`OK: ${sustituidos} marcadores sustituidos en dist/index.html (projectId: ${valores.projectId}; appCheck: ${valores.appCheckSiteKey ? 'sí' : 'no'}; debug token: ${valores.appCheckDebugToken ? 'sí' : 'no'}). Valores no impresos.`);