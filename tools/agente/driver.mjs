/**
 * Driver CDP del jugador agéntico (mazerpg).
 *
 * Lanza el cliente REAL del juego (vite preview sobre dist/ + chrome-headless-shell
 * de Playwright) y lo conduce por CDP: teclado sintetizado en window (camino probado
 * por scripts/smoke_movimiento.mjs) y snapshot de solo lectura vía
 * window.__mazerpgAgente (activo con ?agent=1).
 *
 * Sin dependencias nuevas: faye-websocket llega como transitiva de firebase (pnpm).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = resolve(fileURLToPath(new URL('../..', import.meta.url)));

const CHROMIUM_CANDIDATOS = [
  join(process.env.HOME || '', '.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell'),
  join(process.env.HOME || '', '.cache/ms-playwright/chromium-1248/chrome-linux64/chrome'),
];

export const SLEEP = (ms) => new Promise((r) => setTimeout(r, ms));

const DIRECCIONES = {
  arriba: 'ArrowUp', norte: 'ArrowUp', up: 'ArrowUp', w: 'ArrowUp', arrowup: 'ArrowUp',
  abajo: 'ArrowDown', sur: 'ArrowDown', down: 'ArrowDown', s: 'ArrowDown', arrowdown: 'ArrowDown',
  izquierda: 'ArrowLeft', oeste: 'ArrowLeft', left: 'ArrowLeft', a: 'ArrowLeft', arrowleft: 'ArrowLeft',
  derecha: 'ArrowRight', este: 'ArrowRight', right: 'ArrowRight', d: 'ArrowRight', arrowright: 'ArrowRight',
};

export function direccionATecla(direccion) {
  if (typeof direccion !== 'string') return null;
  return DIRECCIONES[direccion.trim().toLowerCase()] ?? null;
}

function localizarChromium() {
  for (const ruta of CHROMIUM_CANDIDATOS) {
    if (existsSync(ruta) && spawnSync(ruta, ['--version'], { stdio: 'ignore' }).status === 0) return ruta;
  }
  for (const nombre of ['chromium', 'chromium-browser', 'google-chrome']) {
    if (spawnSync(nombre, ['--version'], { stdio: 'ignore' }).status === 0) return nombre;
  }
  throw new Error('chrome-headless-shell no encontrado (se esperaba en ~/.cache/ms-playwright)');
}

function puertoLibre() {
  return new Promise((ok, fallo) => {
    const s = net.createServer();
    s.on('error', fallo);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => ok(p));
    });
  });
}

function esperarPreview(puerto, ruta = '/', intentos = 80) {
  return new Promise((ok, fallo) => {
    const t = setInterval(() => {
      fetch(`http://localhost:${puerto}${ruta}`)
        .then((r) => { if (r.ok) { clearInterval(t); ok(); } })
        .catch(() => {});
      if (intentos-- <= 0) { clearInterval(t); fallo(new Error('preview no responde')); }
    }, 250);
  });
}

function conectarWs(url) {
  return new Promise((ok, fallo) => {
    const websockets = join(RAIZ, 'node_modules/.pnpm');
    if (!existsSync(websockets)) return fallo(new Error('node_modules/.pnpm no encontrado: ejecuta pnpm install'));
    const paquete = readdirSync(websockets).find((d) => d.startsWith('faye-websocket@'));
    if (!paquete) return fallo(new Error('faye-websocket no encontrado (transitiva de firebase)'));
    const ruta = 'file://' + join(websockets, paquete, 'node_modules/faye-websocket/lib/faye/websocket.js');
    import(ruta)
      .then((mod) => {
        const Cliente = (mod.default || mod).Client || (mod.default || mod).WebSocket;
        const ws = new Cliente(url, [], { extensions: [] });
        ws.on('open', () => ok(ws));
        ws.on('error', fallo);
      })
      .catch(fallo);
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.ws.on('message', (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { ok, fallo } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) fallo(new Error(`${msg.error.message} (${msg.error.code})`));
        else ok(msg.result);
        return;
      }
      for (const l of this.listeners) l(msg);
    });
  }
  comando(metodo, params = {}, sesion = null) {
    const id = ++this.id;
    return new Promise((ok, fallo) => {
      this.pending.set(id, { ok, fallo });
      this.ws.send(JSON.stringify({ id, method: metodo, params, sessionId: sesion || undefined }));
    });
  }
  on(escucha) { this.listeners.push(escucha); }
}

async function evaluar(handle, expr) {
  const r = await handle.cdp.comando('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, handle.sesion);
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error(`eval fallo: ${d.text} ${d.exception?.description || ''}`);
  }
  return r.result?.value;
}

async function esperar(handle, condicion, ms, etiqueta) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    try {
      if (await evaluar(handle, condicion)) return true;
    } catch { /* la página puede estar recargando */ }
    await SLEEP(250);
  }
  throw new Error(`timeout esperando: ${etiqueta}`);
}

/** Lanza preview + navegador y devuelve el handle de la sesión del agente. */
export async function lanzar({ url = null, perfil = null, mantenerPerfil = false, puertoPreview = null } = {}) {
  const chromium = localizarChromium();
  const perfilDir = perfil ?? mkdtempSync(join(tmpdir(), 'mazerpg-agente-'));
  let preview = null;
  let urlFinal = url;
  let puertoPreviewUsado = null;

  if (!urlFinal) {
    if (!existsSync(join(RAIZ, 'dist', 'index.html'))) {
      throw new Error('dist/ no existe: ejecuta `pnpm build` antes de lanzar el agente sin url');
    }
    const puerto = puertoPreview ?? await puertoLibre();
    puertoPreviewUsado = puerto;
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(puerto), '--strictPort'], {
      cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
    });
    await esperarPreview(puerto);
    urlFinal = `http://localhost:${puerto}/`;
  }
  if (!/[?&]agent=1(&|$)/.test(urlFinal)) {
    urlFinal += (urlFinal.includes('?') ? '&' : '?') + 'agent=1';
  }

  const chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--user-data-dir=${perfilDir}`, '--remote-debugging-port=0', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const wsUrl = await new Promise((ok, fallo) => {
    let buf = '';
    const t = setTimeout(() => fallo(new Error('DevTools no anunció endpoint')), 20000);
    chrome.stderr.on('data', (d) => {
      buf += d.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(t); ok(m[1]); }
    });
    chrome.on('exit', (code) => { clearTimeout(t); fallo(new Error(`chromium terminó (${code})`)); });
  });

  const cdpWs = await conectarWs(wsUrl);
  const cdp = new Cdp(cdpWs);
  const { targetId } = await cdp.comando('Target.createTarget', { url: urlFinal });
  const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
  await cdp.comando('Runtime.enable', {}, sessionId);

  const handle = {
    cdp, cdpWs, sesion: sessionId, url: urlFinal, chrome, preview, perfil: perfilDir,
    puertoPreview: puertoPreviewUsado,
    mantenerPerfil: mantenerPerfil || !!perfil, consola: [], cerrado: false,
  };
  cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.consoleAPICalled') {
      const texto = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      handle.consola.push(`[${msg.params.type}] ${texto}`);
    }
  });

  await esperar(handle, '!!window.game', 20000, 'window.game expuesto');
  return handle;
}

export async function cerrar(handle) {
  if (!handle || handle.cerrado) return;
  handle.cerrado = true;
  // Apagado limpio: Chrome vuelca localStorage (casa/mundo del agente) al salir.
  try { await handle.cdp.comando('Browser.close'); } catch { /* ya cerrado */ }
  await new Promise((ok) => {
    if (handle.chrome.exitCode !== null || handle.chrome.killed) return ok();
    handle.chrome.once('exit', () => ok());
    try { handle.chrome.kill(); } catch { /* sin proceso */ }
    setTimeout(ok, 5000);
  });
  try { await handle.cdpWs.close(); } catch { /* ya cerrado */ }
  if (handle.preview) {
    try { process.kill(-handle.preview.pid); } catch { /* ya muerto */ }
  }
  if (!handle.mantenerPerfil) {
    try { rmSync(handle.perfil, { recursive: true, force: true }); } catch { /* sin permiso */ }
  }
}

/** Arranca el juego en modo UN JUGADOR con la dificultad dada. */
export async function iniciarSolo(handle, dificultad = 'facil') {
  await esperar(handle, '!!window.__mazerpgAgente', 15000, 'instrumentación del agente');
  await evaluar(handle, "document.getElementById('btnSolo').click()");
  await esperar(handle, "document.getElementById('difficultyModal')?.style.display === 'flex'", 5000, 'modal de dificultad');
  const clic = await evaluar(handle, `(() => { const b = document.querySelector('.diff-btn[data-diff="${dificultad}"]'); if (!b) return false; b.click(); return true; })()`);
  if (!clic) throw new Error(`dificultad desconocida: ${dificultad}`);
  // Si hay casa guardada, el lobby encadena el modal «HOUSING ENCONTRADO» y el
  // arranque queda en espera: el agente adopta su casa (mismo camino que un humano).
  await SLEEP(250);
  const housingModal = await evaluar(handle, `document.getElementById('housingModal')?.style.display === 'flex'`);
  if (housingModal) await evaluar(handle, "document.getElementById('btnHousingUsar').click()");
  await esperar(handle, 'window.game.motorIniciado === true', 20000, 'motor iniciado');
  await esperar(handle, '!!window.game.gestorMundo.nodoActivoId', 10000, 'nodo activo');
  await SLEEP(400);
  return snapshot(handle);
}

/** Configura el carácter del agente (mismos campos que la creación de personaje). */
export async function configurarPersonaje(handle, { nombre, clase, color } = {}) {
  const expr = `(() => {
    const g = window.game, p = g.protagonista;
    const nombre = ${JSON.stringify(nombre ?? null)};
    const clase = ${JSON.stringify(clase ?? null)};
    const color = ${JSON.stringify(color ?? null)};
    if (typeof g.onSaveCharacter === 'function') {
      g.onSaveCharacter(nombre ?? p.nombre, color ?? p.color, clase ?? p.clase, p.apariencia);
      g.onRerollStats(clase ?? p.clase);
    } else {
      if (nombre) p.nombre = nombre;
      if (clase) p.clase = clase;
      if (color) p.color = color;
    }
    p.personajeCreado = true;
    return { nombre: p.nombre, clase: p.clase, color: p.color };
  })()`;
  return evaluar(handle, expr);
}

export async function snapshot(handle) {
  const s = await evaluar(handle, 'window.__mazerpgAgente && window.__mazerpgAgente.snapshot()');
  if (!s) throw new Error('snapshot no disponible (¿falta ?agent=1?)');
  return s;
}

/** Mapa compacto (bitmasks) para navegación: 1=sup, 2=inf, 4=izq, 8=der, 16=transitable. */
export async function mapa(handle) {
  const m = await evaluar(handle, 'window.__mazerpgAgente && window.__mazerpgAgente.mapa()');
  if (!m) throw new Error('mapa no disponible (¿falta ?agent=1?)');
  return m;
}

/** Pulsa una tecla: keydown + keyup en window (el juego escucha ahí). */
export async function pulsar(handle, tecla) {
  await evaluar(handle, `window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(tecla)}, bubbles: true }))`);
  await SLEEP(60);
  await evaluar(handle, `window.dispatchEvent(new KeyboardEvent('keyup', { key: ${JSON.stringify(tecla)}, bubbles: true }))`);
  return { ok: true, tecla };
}

/** Mueve el personaje en una dirección (ES/EN/wasd/flecha), hasta `pasos`. */
export async function mover(handle, direccion, pasos = 1) {
  const tecla = direccionATecla(direccion);
  if (!tecla) throw new Error(`dirección inválida: ${direccion} (usa arriba/abajo/izquierda/derecha)`);
  const desde = (await snapshot(handle)).personaje;
  let movidos = 0;
  for (let i = 0; i < Math.max(1, pasos); i++) {
    const antes = (await snapshot(handle)).personaje;
    await pulsar(handle, tecla);
    await SLEEP(240);
    const despues = (await snapshot(handle)).personaje;
    if (antes.fila === despues.fila && antes.columna === despues.columna) break;
    movidos++;
  }
  const hasta = (await snapshot(handle)).personaje;
  return { ok: true, desde: { fila: desde.fila, columna: desde.columna }, hasta: { fila: hasta.fila, columna: hasta.columna }, movidos, movido: movidos > 0 };
}

/** Abre la casa del agente por la vía legítima del juego (travesía por conector). */
export async function usarCasa(handle) {
  const r = await evaluar(handle, `(() => { const g = window.game; if (typeof g.teleportHousing !== 'function') return { ok: false, error: 'sin teleportHousing' }; g.teleportHousing(); return { ok: true }; })()`);
  await SLEEP(900);
  return { ...r, estado: await snapshot(handle) };
}

/** Sale de la casa del agente por su portal de vuelta (si está dentro). */
export async function salirCasa(handle) {
  const r = await evaluar(handle, `(() => {
    const g = window.game;
    const nodo = g.nodoActivo;
    if (!nodo || nodo.tipo !== 'personal') return { ok: false, error: 'no estás en una casa' };
    const id = g.networkHttp?.idLocal ?? g.network?.idLocal;
    const c = g.gestorMundo.conectores.get('housing-portal-' + id + '-vuelta');
    if (!c) return { ok: false, error: 'sin portal de vuelta' };
    g.atravesarConector(g.protagonista, c);
    return { ok: true, nodo: g.nodoActivo?.id };
  })()`);
  await SLEEP(900);
  return { ...r, estado: await snapshot(handle) };
}

/** Espera una condición JS arbitraria sobre la página. */
export { esperar, evaluar };
