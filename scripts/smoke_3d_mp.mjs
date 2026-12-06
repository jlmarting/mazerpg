/**
 * Smoke de multijugador en 3D (HTTP, 2 clientes) — F4.
 *
 * Host e invitado cargan con `?render=3d`. Se comprueba que se ven (entidad
 * remota con billboard en escena), que la posición viaja coherente, que el
 * invitado aplica el tema `casa` del host (LEARN 79) y que el presupuesto 3D
 * del invitado se mantiene dentro de spec §8.
 *
 * Uso: node scripts/smoke_3d_mp.mjs [--keep]
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO_PREVIEW = 4323;
const URL_JUEGO = `http://localhost:${PUERTO_PREVIEW}/?render=3d`;
const CHROMIUM_CANDIDATOS = [
  join(process.env.HOME || '', '.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell'),
  join(process.env.HOME || '', '.cache/ms-playwright/chromium-1248/chrome-linux64/chrome'),
];
const KEEP = process.argv.includes('--keep');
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
  const websockets = join(RAIZ, 'node_modules/.pnpm');
  const paquete = readdirSync(websockets).find((d) => d.startsWith('faye-websocket@'));
  if (!paquete) return Promise.reject(new Error('faye-websocket no encontrado'));
  const ruta = 'file://' + join(websockets, paquete, 'node_modules/faye-websocket/lib/faye/websocket.js');
  return import(ruta).then((mod) => new Promise((ok, fallo) => {
    const Cliente = (mod.default || mod).Client || (mod.default || mod).WebSocket;
    const ws = new Cliente(url, [], { extensions: [] });
    ws.on('open', () => ok(ws));
    ws.on('error', fallo);
  }));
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
  comando(metodo, params = {}, sesion = null) {
    const id = ++this.id;
    return new Promise((ok, fallo) => {
      this.pending.set(id, { ok, fallo });
      this.ws.send(JSON.stringify({ id, method: metodo, params, sessionId: sesion || undefined }));
    });
  }
  on(escucha) { this.listeners.push(escucha); }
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

async function main() {
  const chromium = localizarChromium();
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-smoke-3d-mp-'));
  let signaling = null;
  let preview = null;
  let chrome = null;
  let fallos = 0;
  const pase = (n) => console.log(`  PASS ${n}`);
  const pana = (n, extra = '') => { console.error(`  FALLO ${n} ${extra}`); fallos++; };

  try {
    let signalingVivo = false;
    try {
      const r = await fetch('http://localhost:8080/');
      signalingVivo = r.status < 500;
    } catch { /* no vivo */ }
    if (!signalingVivo) {
      signaling = spawn('node', ['server/signaling.mjs'], { cwd: RAIZ, stdio: 'ignore', detached: true });
    }
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO_PREVIEW), '--strictPort'], {
      cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'], detached: true,
    });
    await esperarPuerto(8080, 'signaling');
    await esperarPuerto(PUERTO_PREVIEW, 'preview');

    chrome = spawn(chromium, [
      '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      `--user-data-dir=${perfil}`, '--remote-debugging-port=0', 'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    const wsUrl = await new Promise((ok, fallo) => {
      let buf = '';
      const t = setTimeout(() => fallo(new Error('DevTools no anunció endpoint')), 20000);
      chrome.stderr.on('data', (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(t); ok(m[1]); }
      });
    });
    const cdp = new Cdp(await conectarWs(wsUrl));

    const errores = new Map();
    cdp.on((msg) => {
      if (!msg.sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const lista = errores.get(msg.sessionId) || [];
        lista.push(msg.params.exceptionDetails?.exception?.description || 'excepción');
        errores.set(msg.sessionId, lista);
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        const lista = errores.get(msg.sessionId) || [];
        lista.push(`[log ${msg.params.entry.url || ''}] ${msg.params.entry.text}`);
        errores.set(msg.sessionId, lista);
      }
    });

    async function abrirPagina() {
      const { targetId } = await cdp.comando('Target.createTarget', { url: URL_JUEGO });
      const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
      await cdp.comando('Runtime.enable', {}, sessionId);
      await cdp.comando('Log.enable', {}, sessionId);
      await esperar(cdp, sessionId, '!!window.game', 20000, 'window.game');
      return sessionId;
    }

    // --- Host ------------------------------------------------------------
    const host = await abrirPagina();
    await esperar(cdp, host, `window.game.renderer?.modo === '3d'`, 20000, 'host en 3D');
    await evaluar(cdp, host, `document.getElementById('btnModoHttp')?.click()`);
    await evaluar(cdp, host, `document.getElementById('btnCrearPartida')?.click()`);
    await evaluar(cdp, host, `document.querySelector('.diff-btn[data-diff="facil"]')?.click()`);
    await SLEEP(1200);
    await evaluar(cdp, host, `document.getElementById('housingModal')?.style.display === 'flex' ? document.getElementById('btnHousingUsar')?.click() : null`);
    await esperar(cdp, host, 'window.game.motorIniciado === true', 25000, 'host motor');
    const sala = await evaluar(cdp, host, `window.game.networkHttp?.idPartidaActual ?? null`);
    if (!sala) throw new Error('host sin sala');

    // --- Invitado --------------------------------------------------------
    const invitado = await abrirPagina();
    await esperar(cdp, invitado, `window.game.renderer?.modo === '3d'`, 20000, 'invitado en 3D');
    await evaluar(cdp, invitado, `document.getElementById('btnModoHttp')?.click()`);
    await evaluar(cdp, invitado, `window.game.onJoinGame(${JSON.stringify(sala)}, 'http')`);
    await esperar(cdp, invitado, 'window.game.motorIniciado === true', 30000, 'invitado motor');

    if (await evaluar(cdp, host, `window.game.renderer.modo === '3d'`) && await evaluar(cdp, invitado, `window.game.renderer.modo === '3d'`)) {
      pase('ambos clientes renderizan en 3D');
    } else {
      pana('ambos clientes renderizan en 3D');
    }

    // --- Se ven ----------------------------------------------------------
    await esperar(cdp, host, 'window.game.remotosActivos.size >= 1', 20000, 'host ve invitado');
    await esperar(cdp, invitado, 'window.game.remotosActivos.size >= 1', 20000, 'invitado ve host');
    pase('cada cliente ve al otro en la red');

    await esperar(cdp, host, `[...window.game.remotosActivos.values()].some((r) => !!r.entidad)`, 10000, 'host con entidad remota');
    await esperar(cdp, invitado, `[...window.game.remotosActivos.values()].some((r) => !!r.entidad)`, 10000, 'invitado con entidad remota');

    // Se ven cuando están juntos. La niebla de guerra culea entidades lejanas
    // (correcto en 2D y en 3D), así que para el assert del billboard se apaga
    // el culling por niebla y el host —lado autoritativo— se coloca en la
    // celda del invitado. El resto del smoke corre con la niebla real.
    for (const sesion of [host, invitado]) {
      await evaluar(cdp, sesion, `window.game.config.vistaDebugActivada = true`);
    }
    const posInvitado = JSON.parse(await evaluar(cdp, invitado, `JSON.stringify({ f: window.game.protagonista.fila, c: window.game.protagonista.columna })`));
    await evaluar(cdp, host, `(() => {
      const p = window.game.protagonista;
      p.fila = ${posInvitado.f}; p.columna = ${posInvitado.c};
      p.visualFila = ${posInvitado.f}; p.visualColumna = ${posInvitado.c};
      return true;
    })()`);
    await SLEEP(1500);

    const diagnostico = (etiqueta) => `JSON.stringify({
      remotos: [...window.game.remotosActivos.values()].filter((r) => !!r.entidad).length,
      remotosEnEscena: [...window.game.remotosActivos.values()].filter((r) => r.entidad && window.game.renderer.entidades.has(r.entidad)).length,
      detalle: [...window.game.remotosActivos.values()].map((r) => r.entidad ? {
        etiqueta: '${etiqueta}',
        f: r.entidad.fila, c: r.entidad.columna,
        vf: r.entidad.visualFila, vc: r.entidad.visualColumna,
        estado: r.entidad.estadoVida, vivo: r.entidad.estaVivo, clase: r.entidad.clase,
        enEscena: window.game.renderer.entidades.has(r.entidad),
        debug: window.game.config.vistaDebugActivada,
        avistada: (window.game.mapaLaberinto[Math.round(r.entidad.visualFila)]?.[Math.round(r.entidad.visualColumna)]?.ultimoAvistamiento ?? 0) > 0,
      } : null),
    })`;
    for (const [sesion, etiqueta] of [[host, 'host'], [invitado, 'invitado']]) {
      try {
        await esperar(cdp, sesion, `[...window.game.remotosActivos.values()].some((r) => r.entidad && window.game.renderer.entidades.has(r.entidad))`, 8000, `${etiqueta} entidad remota en escena`);
        pase(`${etiqueta} pinta al otro como billboard`);
      } catch (e) {
        pana(`${etiqueta} pinta entidad remota`, await evaluar(cdp, sesion, diagnostico(etiqueta)));
      }
    }

    // Volver a la niebla real: el resto del smoke no la desactiva.
    for (const sesion of [host, invitado]) {
      await evaluar(cdp, sesion, `window.game.config.vistaDebugActivada = false`);
    }

    // --- Posición coherente ---------------------------------------------
    try {
      await esperar(cdp, host, `(() => {
        const rem = [...window.game.remotosActivos.values()].find((r) => !!r.entidad)?.entidad;
        const g = window.game.protagonista;
        return !!rem && Math.abs(rem.fila - g.fila) <= 2 && Math.abs(rem.columna - g.columna) <= 2;
      })()`, 12000, 'host sincroniza la posición del invitado');
      const posiciones = JSON.parse(await evaluar(cdp, host, `JSON.stringify((() => {
        const rem = [...window.game.remotosActivos.values()].find((r) => !!r.entidad)?.entidad;
        return rem ? { f: rem.fila, c: rem.columna } : null;
      })())`));
      const guestPropia = JSON.parse(await evaluar(cdp, invitado, `JSON.stringify({ f: window.game.protagonista.fila, c: window.game.protagonista.columna })`));
      // El invitado se mueve por interpolación; se comparan contra su celda
      // redondeada con tolerancia de 2 para no depender del frame exacto.
      if (posiciones && Math.abs(posiciones.f - Math.round(guestPropia.f)) <= 2 && Math.abs(posiciones.c - Math.round(guestPropia.c)) <= 2) {
        pase(`posición coherente (host ve ${posiciones.f},${posiciones.c}; invitado en ${guestPropia.f},${guestPropia.c})`);
      } else {
        pana('posición coherente', JSON.stringify({ hostVe: posiciones, invitado: guestPropia }));
      }
    } catch (e) {
      pana('posición coherente', e.message);
    }

    if (process.argv.includes('--shot')) {
      const dir = join(RAIZ, 'test-results');
      mkdirSync(dir, { recursive: true });
      for (const sesion of [host, invitado]) {
        await cdp.comando('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sesion);
      }
      await SLEEP(900);
      for (const [sesion, nombre] of [[host, 'host'], [invitado, 'invitado']]) {
        const shot = await cdp.comando('Page.captureScreenshot', { format: 'png' }, sesion);
        const destino = join(dir, `3d-mp-${nombre}.png`);
        writeFileSync(destino, Buffer.from(shot.data, 'base64'));
        console.log(`  SHOT ${destino}`);
      }
    }

    // --- Tema casa del host (LEARN 79) en 3D ----------------------------
    const housing = await evaluar(cdp, host, `(() => { try { window.game.teleportHousing(); return true; } catch (e) { return String(e); } })()`);
    if (housing === true) {
      try {
        await esperar(cdp, host, `window.game.nodoActivo?.tipo === 'personal'`, 15000, 'host en su casa');
        await esperar(cdp, invitado, `window.game.renderer.ambiente === 'casa'`, 15000, 'invitado con tema casa');
        pase('invitado aplica el tema casa del host en 3D');
      } catch (e) {
        pana('invitado aplica el tema casa del host', e.message);
      }
    } else {
      pana('host entra en su casa', String(housing));
    }

    // --- Presupuesto del invitado ---------------------------------------
    const stats = await evaluar(cdp, invitado, `typeof window.game.renderer.estadisticas === 'function' ? JSON.stringify(window.game.renderer.estadisticas()) : null`);
    if (stats) {
      const st = JSON.parse(stats);
      if (st.drawCalls > 0 && st.drawCalls <= 120) pase(`presupuesto 3D del invitado (${st.drawCalls} draw calls, ${st.triangulos} tri, ${st.texturasMB} MB)`);
      else pana('presupuesto 3D del invitado', stats);
    } else {
      pana('estadisticas del invitado disponibles');
    }

    // --- Consola --------------------------------------------------------
    for (const [sesion, etiqueta] of [[host, 'host'], [invitado, 'invitado']]) {
      const limpios = (errores.get(sesion) || []).filter((e) => !/favicon|WebGL|GPU stall|SwiftShader/i.test(e));
      if (limpios.length === 0) pase(`sin errores de consola (${etiqueta})`);
      else pana(`sin errores de consola (${etiqueta})`, limpios.slice(0, 3).join(' | '));
    }
  } catch (e) {
    pana('ejecución', e.message);
  } finally {
    if (!KEEP) {
      try { chrome?.kill('SIGKILL'); } catch { /* ya cerrado */ }
      try { process.kill(-preview.pid, 'SIGKILL'); } catch { /* ya cerrado */ }
      try { if (signaling) process.kill(-signaling.pid, 'SIGKILL'); } catch { /* ya cerrado */ }
      try { rmSync(perfil, { recursive: true, force: true }); } catch { /* chrome aún cerrando */ }
    }
  }

  console.log(`\n[smoke3d_mp] ${fallos === 0 ? 'TODO VERDE' : fallos + ' FALLO(S)'}`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => { console.error('[smoke3d_mp] error fatal:', e); process.exit(1); });
