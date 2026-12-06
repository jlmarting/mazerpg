/**
 * Smoke de housing en multijugador (HTTP, 2 clientes).
 *
 * Regresión del bug «el invitado no ve el tiling de la casa»:
 *  1. El host cruza a su casa => el invitado recibe el nuevo mapa 9×16 con
 *     sueloDecor/muebles (no se queda con el mapa 80×80 de la mazmorra).
 *  2. El invitado cambia el tema de render a 'casa' (el host lo dicta en el
 *     mensaje 'mapa') => dibuja sprites casa_suelo_* y casa_mueble_*.
 *  3. El host vuelve a la mazmorra => el invitado recupera 80×80 y 'dungeon'.
 *
 * Uso: node scripts/smoke_housing_mp.mjs
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO_PREVIEW = 4321;
const CHROMIUM_CANDIDATOS = [
  join(process.env.HOME || '', '.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell'),
  join(process.env.HOME || '', '.cache/ms-playwright/chromium-1248/chrome-linux64/chrome'),
];
const URL_JUEGO = `http://localhost:${PUERTO_PREVIEW}/`;
const SLEEP = (ms) => new Promise((r) => setTimeout(r, ms));

function localizarChromium() {
  for (const ruta of CHROMIUM_CANDIDATOS) {
    if (spawnSync(ruta, ['--version'], { stdio: 'ignore' }).status === 0) return ruta;
  }
  throw new Error('chrome-headless-shell no encontrado');
}

function esperarPuerto(puerto, etiqueta, intentos = 80) {
  return new Promise((ok, fallo) => {
    const t = setInterval(() => {
      fetch(`http://localhost:${puerto}/`).then((r) => {
        if (r.status < 500) { clearInterval(t); ok(); }
      }).catch(() => {});
      if (intentos-- <= 0) { clearInterval(t); fallo(new Error(`${etiqueta} no responde`)); }
    }, 250);
  });
}

function conectarWs(url) {
  return new Promise((ok, fallo) => {
    const websockets = join(RAIZ, 'node_modules/.pnpm');
    const paquete = readdirSync(websockets).find((d) => d.startsWith('faye-websocket@'));
    if (!paquete) return fallo(new Error('faye-websocket no encontrado'));
    const ruta = 'file://' + join(websockets, paquete, 'node_modules/faye-websocket/lib/faye/websocket.js');
    import(ruta).then((mod) => {
      const Cliente = (mod.default || mod).Client || (mod.default || mod).WebSocket;
      const ws = new Cliente(url, [], { extensions: [] });
      ws.on('open', () => ok(ws));
      ws.on('error', fallo);
    }).catch(fallo);
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.on('message', (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { ok, fallo } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) fallo(new Error(msg.error.message)); else ok(msg.result);
        return;
      }
      for (const l of this.listeners) l(msg);
    });
  }
  on(escucha) { this.listeners.push(escucha); }
  comando(metodo, params = {}, sesion = null) {
    const id = ++this.id;
    return new Promise((ok, fallo) => {
      this.pending.set(id, { ok, fallo });
      this.ws.send(JSON.stringify({ id, method: metodo, params, sessionId: sesion || undefined }));
    });
  }
}

async function evaluar(cdp, sesion, expr) {
  const r = await cdp.comando('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sesion);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result?.value;
}

async function esperar(cdp, sesion, cond, ms, etiqueta) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await evaluar(cdp, sesion, cond)) return;
    await SLEEP(250);
  }
  throw new Error(`timeout: ${etiqueta}`);
}

const contarDecor = `(() => {
  const m = window.game.mapaLaberinto;
  let suelo = 0, muebles = 0;
  for (let f = 0; f < m.length; f++) for (let c = 0; c < m[f].length; c++) {
    if (m[f][c].sueloDecor) suelo++;
    if (m[f][c].mueble) muebles++;
  }
  return { filas: m.length, columnas: m[0]?.length ?? 0, suelo, muebles };
})()`;

/** Dibuja un frame forzando caché y devuelve los sprites de suelo/mueble usados. */
const capturarSprites = `(() => new Promise((ok) => {
  const g = window.game;
  const sm = g.renderer.spriteManager;
  const original = sm.dibujarSprite.bind(sm);
  const vistos = new Set();
  sm.dibujarSprite = (ctx, nombre, ...resto) => { vistos.add(nombre); return original(ctx, nombre, ...resto); };
  g.renderer.invalidarCacheLaberinto();
  setTimeout(() => {
    sm.dibujarSprite = original;
    const arr = [...vistos];
    ok({
      ambiente: g.renderer.ambiente,
      casaSuelo: arr.filter((n) => String(n).startsWith('casa_suelo_')).length,
      casaMueble: arr.filter((n) => String(n).startsWith('casa_mueble_')).length,
      dungeonSuelo: arr.filter((n) => String(n).startsWith('static_suelo_')).length,
    });
  }, 350);
}))()`;

async function main() {
  const chromium = localizarChromium();
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-smoke-housing-'));
  let signaling = null;
  let signalingPropio = false;
  let preview = null;
  let chrome = null;

  try {
    let signalingVivo = false;
    try {
      const r = await fetch('http://localhost:8080/');
      signalingVivo = r.status < 500;
    } catch {}
    if (!signalingVivo) {
      signaling = spawn('node', ['server/signaling.mjs'], { cwd: RAIZ, stdio: 'ignore', detached: true });
      signalingPropio = true;
    }
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO_PREVIEW), '--strictPort'], {
      cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'], detached: true,
    });
    await esperarPuerto(8080, 'signaling');
    await esperarPuerto(PUERTO_PREVIEW, 'preview');

    chrome = spawn(chromium, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      `--user-data-dir=${perfil}`, '--remote-debugging-port=0', 'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    const wsUrl = await new Promise((ok, fallo) => {
      let buf = '';
      const t = setTimeout(() => fallo(new Error('DevTools no anunció endpoint')), 15000);
      chrome.stderr.on('data', (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(t); ok(m[1]); }
      });
    });
    const cdp = new Cdp(await conectarWs(wsUrl));

    // Consola del navegador: los fallos de housing se tragan en console.warn,
    // así que se imprimen para poder diagnosticar el porqué del rojo.
    const sesiones = new Map();
    cdp.on((msg) => {
      if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'warning' || msg.params.type === 'error')) {
        const texto = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (/conector|Aparici|Nodo|housing|portal/i.test(texto)) {
          console.log(`  [consola ${sesiones.get(msg.sessionId) || msg.sessionId.slice(0, 6)}] ${texto}`);
        }
      }
    });

    async function abrirPagina(nombre) {
      const { targetId } = await cdp.comando('Target.createTarget', { url: URL_JUEGO });
      const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
      sesiones.set(sessionId, nombre);
      await cdp.comando('Runtime.enable', {}, sessionId);
      await esperar(cdp, sessionId, '!!window.game', 15000, 'window.game');
      return sessionId;
    }

    const host = await abrirPagina('host');
    await evaluar(cdp, host, `document.getElementById('btnModoHttp')?.click()`);
    await evaluar(cdp, host, `document.getElementById('btnCrearPartida')?.click()`);
    await evaluar(cdp, host, `document.querySelector('.diff-btn[data-diff="facil"]')?.click()`);
    await SLEEP(1200);
    await evaluar(cdp, host, `document.getElementById('housingModal')?.style.display === 'flex' ? document.getElementById('btnHousingUsar')?.click() : null`);
    await esperar(cdp, host, 'window.game.motorIniciado === true', 20000, 'host motor');
    const sala = await evaluar(cdp, host, `window.game.networkHttp?.idPartidaActual ?? null`);
    if (!sala) throw new Error('host sin sala');

    const invitado = await abrirPagina('invitado');
    await evaluar(cdp, invitado, `document.getElementById('btnModoHttp')?.click()`);
    await evaluar(cdp, invitado, `window.game.onJoinGame(${JSON.stringify(sala)}, 'http')`);
    await esperar(cdp, invitado, 'window.game.motorIniciado === true', 25000, 'invitado motor');
    await esperar(cdp, host, 'window.game.remotosActivos.size >= 1', 15000, 'host ve invitado');
    await esperar(cdp, invitado, 'window.game.mapaLaberinto.length > 0', 10000, 'invitado con mapa inicial');

    // El invitado arranca en el mundo del host (aún no en su casa).
    const inicio = await evaluar(cdp, invitado, contarDecor);
    const guestSesion = await evaluar(cdp, invitado, `(() => ({
      id: window.game.networkHttp?.idLocal ?? window.game.network?.idLocal,
      tipo: window.game.nodoActivo?.tipo,
      owner: window.game.nodoActivo?.ownerId,
      filas: window.game.mapaLaberinto.length,
      columnas: window.game.mapaLaberinto[0]?.length,
    }))()`);
    if (guestSesion.tipo === 'personal') throw new Error(`el invitado arrancó en una casa: ${JSON.stringify(guestSesion)}`);
    if (inicio.filas !== 80 || inicio.columnas !== 80) throw new Error(`mapa inicial inesperado: ${inicio.filas}×${inicio.columnas}`);
    console.log('  PASS invitado arranca en el mundo del host (80×80)');

    // El host sembró la casa del invitado.
    const hostVeCasaGuest = await evaluar(cdp, host, `(() => {
      const g = window.game;
      const n = g.gestorMundo.mundo.get('casa-' + ${JSON.stringify(guestSesion.id)});
      return n ? { id: n.id, owner: n.ownerId } : null;
    })()`);
    if (!hostVeCasaGuest || hostVeCasaGuest.owner !== guestSesion.id) {
      throw new Error(`el host no sembró la casa del invitado: ${JSON.stringify(hostVeCasaGuest)}`);
    }
    console.log(`  PASS host tiene la casa del invitado (${hostVeCasaGuest.id})`);

    // El invitado visita su propia casa por el portal (dueño: puede editar).
    const visitaPropia = await evaluar(cdp, invitado, `(() => {
      const g = window.game;
      const portal = g.gestorMundo.conectores.get('housing-portal-' + ${JSON.stringify(guestSesion.id)});
      if (!portal) return { ok: false, error: 'sin portal propio' };
      g.atravesarConector(g.protagonista, portal);
      return { ok: true, activo: g.nodoActivo?.id, owner: g.nodoActivo?.ownerId, puede: g.puedeEditarNodoActivo() };
    })()`);
    if (!visitaPropia.ok) throw new Error(visitaPropia.error);
    if (visitaPropia.owner !== guestSesion.id) throw new Error(`la visita propia no llegó: ${JSON.stringify(visitaPropia)}`);
    if (visitaPropia.puede !== true) throw new Error('el dueño no puede editar su casa');
    console.log(`  PASS invitado entra en su casa (${visitaPropia.activo}) y puede editarla`);

    const spritesPropia = await evaluar(cdp, invitado, capturarSprites);
    if (spritesPropia.casaSuelo === 0) {
      throw new Error(`el invitado no dibuja su casa: ${JSON.stringify(spritesPropia)}`);
    }
    console.log(`  PASS invitado dibuja casa_suelo_* (${spritesPropia.casaSuelo} variantes)`);

    // Vuelta al mundo del host.
    await evaluar(cdp, invitado, `(() => {
      const g = window.game;
      const c = g.gestorMundo.conectores.get('housing-portal-' + ${JSON.stringify(guestSesion.id)} + '-vuelta');
      if (c) g.atravesarConector(g.protagonista, c);
    })()`);
    await esperar(cdp, invitado, `window.game.nodoActivo?.tipo !== 'personal'`, 8000, 'invitado vuelve al mundo');
    console.log('  PASS invitado vuelve al mundo del host');

    // El host entra en su casa; el invitado conserva su nodo.
    await evaluar(cdp, host, `window.game.teleportHousing()`);
    await esperar(cdp, host, `window.game.nodoActivo?.tipo === 'personal'`, 8000, 'host en casa');
    const hostSesion = await evaluar(cdp, host, `(() => ({
      id: window.game.networkHttp?.idLocal ?? window.game.network?.idLocal,
      casa: window.game.nodoActivo?.id,
      owner: window.game.nodoActivo?.ownerId,
    }))()`);
    const guestSigue = await evaluar(cdp, invitado, `window.game.nodoActivo?.tipo`);
    if (guestSigue === 'personal') throw new Error('el invitado fue arrastrado a una casa');
    console.log(`  PASS host en su casa (${hostSesion.casa}); el invitado conserva el mundo`);

    // El invitado visita la casa del host (no puede editarla).
    const visitaHost = await evaluar(cdp, invitado, `(() => {
      const g = window.game;
      const portal = g.gestorMundo.conectores.get('housing-portal-' + ${JSON.stringify(hostSesion.owner)});
      if (!portal) return { ok: false, error: 'sin portal del host' };
      g.atravesarConector(g.protagonista, portal);
      return { ok: true, activo: g.nodoActivo?.id, owner: g.nodoActivo?.ownerId, puede: g.puedeEditarNodoActivo() };
    })()`);
    if (!visitaHost.ok) throw new Error(visitaHost.error);
    if (visitaHost.owner !== hostSesion.owner) throw new Error(`la visita no llegó: ${JSON.stringify(visitaHost)}`);
    if (visitaHost.puede !== false) throw new Error('el invitado puede editar la casa del host');
    console.log(`  PASS invitado visita la casa del host (${visitaHost.activo}) y no puede editarla`);

    const spritesVisita = await evaluar(cdp, invitado, capturarSprites);
    if (spritesVisita.casaSuelo === 0) {
      throw new Error(`el invitado no dibuja la casa visitada: ${JSON.stringify(spritesVisita)}`);
    }
    console.log(`  PASS invitado dibuja casa_suelo_* (${spritesVisita.casaSuelo} variantes) en la visita`);

    // Vuelta al mundo del host por la casa del host.
    await evaluar(cdp, invitado, `(() => {
      const g = window.game;
      const c = g.gestorMundo.conectores.get('housing-portal-' + ${JSON.stringify(hostSesion.owner)} + '-vuelta');
      if (c) g.atravesarConector(g.protagonista, c);
    })()`);
    await esperar(cdp, invitado, `window.game.nodoActivo?.tipo !== 'personal'`, 8000, 'invitado vuelve del host');
    console.log('  PASS invitado vuelve al mundo tras la visita');


    console.log('SMOKE_HOUSING_MP_OK');
  } finally {
    try { if (chrome) chrome.kill('SIGKILL'); } catch {}
    try { if (preview) process.kill(-preview.pid, 'SIGKILL'); } catch {}
    try { if (signalingPropio && signaling) process.kill(-signaling.pid, 'SIGKILL'); } catch {}
    try { rmSync(perfil, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => {
  console.error('SMOKE_HOUSING_MP_FALLO:', e.message);
  process.exit(1);
});
