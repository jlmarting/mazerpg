/**
 * Smoke del pipeline de avatares personalizados (1 cliente, sin red).
 *
 * Verifica: opt-in persistente, compositor con overlay custom (píxel pintado),
 * ocultar/reportar local y el panel de jugadores. El transporte v2 entre dos
 * clientes se cubre en `smoke_firebase.mjs`.
 *
 * Uso: node scripts/smoke_avatar_mp.mjs
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO_PREVIEW = 4321;
const CHROMIUM_CANDIDATOS = [
  join(process.env.HOME || '', '.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell'),
  join(process.env.HOME || '', '.cache/ms-playwright/chromium-1248/chrome-linux64/chrome'),
];

function localizarChromium() {
  for (const ruta of CHROMIUM_CANDIDATOS) {
    if (spawnSync(ruta, ['--version'], { stdio: 'ignore' }).status === 0) return ruta;
  }
  throw new Error('chrome-headless-shell no encontrado en ~/.cache/ms-playwright');
}

function esperarPreview(puerto, intentos = 60) {
  return new Promise((ok, fallo) => {
    const t = setInterval(() => {
      fetch(`http://localhost:${puerto}/`).then((r) => { if (r.ok) { clearInterval(t); ok(); } }).catch(() => {});
      if (intentos-- <= 0) { clearInterval(t); fallo(new Error('preview no responde')); }
    }, 250);
  });
}

function conectarWs(url) {
  return new Promise((ok, fallo) => {
    const websockets = join(RAIZ, 'node_modules/.pnpm');
    import('node:fs').then(({ readdirSync }) => {
      const paquete = readdirSync(websockets).find((d) => d.startsWith('faye-websocket@'));
      if (!paquete) return fallo(new Error('faye-websocket no encontrado'));
      const ruta = 'file://' + join(websockets, paquete, 'node_modules/faye-websocket/lib/faye/websocket.js');
      return import(ruta);
    }).then((mod) => {
      const Cliente = (mod.default || mod).Client || (mod.default || mod).WebSocket;
      const ws = new Cliente(url, [], { extensions: [] });
      ws.on('open', () => ok(ws));
      ws.on('error', (e) => fallo(e));
    }).catch(fallo);
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.ws.on('message', (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { ok, fallo } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) fallo(new Error(`${msg.error.message} (${msg.error.code})`));
        else ok(msg.result);
      }
    });
  }
  comando(metodo, params = {}, sesion = null) {
    const id = ++this.id;
    return new Promise((ok, fallo) => {
      this.pending.set(id, { ok, fallo });
      this.ws.send(JSON.stringify({ id, method: metodo, params, sessionId: sesion || undefined }));
    });
  }
}

const SLEEP = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluar(cdp, sesion, expr) {
  const r = await cdp.comando('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sesion);
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error(`eval fallo: ${d.text} ${d.exception?.description || ''}`);
  }
  return r.result?.value;
}

async function esperar(cdp, sesion, condicion, ms, etiqueta) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await evaluar(cdp, sesion, condicion)) return true;
    await SLEEP(200);
  }
  throw new Error(`timeout esperando: ${etiqueta}`);
}

async function main() {
  const chromium = localizarChromium();
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-avatar-'));
  let preview = null;
  let chrome = null;
  let fallos = 0;
  const pase = (n) => console.log(`  PASS ${n}`);
  const pana = (n, e = '') => { console.error(`  FALLO ${n} ${e}`); fallos++; };

  try {
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO_PREVIEW), '--strictPort'], {
      cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
    });
    await esperarPreview(PUERTO_PREVIEW);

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
    const { targetId } = await cdp.comando('Target.createTarget', { url: `http://localhost:${PUERTO_PREVIEW}/` });
    const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
    await cdp.comando('Runtime.enable', {}, sessionId);
    await esperar(cdp, sessionId, `!!window.game`, 15000, 'window.game');

    const inicial = JSON.parse(await evaluar(cdp, sessionId, `JSON.stringify({
      ver: window.game.renderer.mostrarAvataresCustom,
      label: document.getElementById('btnAvataresCustom')?.textContent,
      ocultos: window.game.renderer.avataresOcultos.size
    })`));
    if (inicial.ver === false && inicial.label === 'AVATARES: CLASE') pase('el opt-in empieza desactivado');
    else pana('el opt-in empieza desactivado', JSON.stringify(inicial));

    await evaluar(cdp, sessionId, `document.getElementById('btnAvataresCustom').click()`);
    const activo = JSON.parse(await evaluar(cdp, sessionId, `JSON.stringify({
      ver: window.game.renderer.mostrarAvataresCustom,
      label: document.getElementById('btnAvataresCustom')?.textContent,
      store: localStorage.getItem('mazerpg.verAvataresCustom')
    })`));
    if (activo.ver === true && activo.store === '1') pase('el toggle activa y persiste el opt-in');
    else pana('el toggle activa y persiste el opt-in', JSON.stringify(activo));

    const comp = JSON.parse(await evaluar(cdp, sessionId, `(() => {
      const rle = btoa(String.fromCharCode(3,255,3,255,3,255,3,255,3,4));
      const a = window.game.protagonista.apariencia || { zonas: {}, piezas: {}, genero: 'm' };
      const zonas = { ...a.zonas };
      const piezas = { ...a.piezas };
      const con = { formato: 2, zonas, genero: 'm', piezas, sprite: { version: 1, ancho: 32, alto: 32, frames: { 'guerrero_m_idle_0': { rle } } } };
      const sin = { formato: 1, zonas, genero: 'm', piezas };
      const c = window.game.renderer.avatarCompositor;
      const nombre = window.game.renderer.spriteManager.obtenerSprite('player_guerrero_idle_0') ? 'player_guerrero_idle_0' : 'player_guerrero_idle';
      const sinKey = c.obtenerVariante(nombre, 'guerrero', 'idle', sin, { custom: false });
      const conKey = c.obtenerVariante(nombre, 'guerrero', 'idle', con, { custom: true });
      let pixel = null;
      if (conKey) {
        const info = window.game.renderer.spriteManager.obtenerSprite(conKey);
        if (info?.image?.getContext) {
          const d = info.image.getContext('2d').getImageData(0, 0, 1, 1).data;
          pixel = [d[0], d[1], d[2], d[3]];
        }
      }
      return JSON.stringify({ sinKey, conKey, pixel });
    })()`));
    if (comp.sinKey === null && comp.conKey) pase('el overlay solo aparece con custom=true');
    else pana('el overlay solo aparece con custom=true', JSON.stringify(comp));
    if (comp.pixel && comp.pixel[0] === 242 && comp.pixel[1] === 201 && comp.pixel[2] === 160 && comp.pixel[3] === 255) pase('el píxel pintado se compone en el canvas');
    else pana('el píxel pintado se compone en el canvas', JSON.stringify(comp.pixel));

    const oculto = JSON.parse(await evaluar(cdp, sessionId, `(() => {
      window.game.registrarAvatarJugador('remoto1', 'Remoto');
      window.game.ocultarAvatar('remoto1');
      const fila = document.querySelector('#avatarJugadores [data-avatar-id="remoto1"]');
      return JSON.stringify({
        enSet: window.game.renderer.avataresOcultos.has('remoto1'),
        store: JSON.parse(localStorage.getItem('mazerpg.avataresOcultos') || '[]'),
        fila: fila?.className || ''
      });
    })()`));
    if (oculto.enSet && oculto.store.includes('remoto1') && oculto.fila.includes('oculto')) pase('ocultar actualiza set, localStorage y panel');
    else pana('ocultar actualiza set, localStorage y panel', JSON.stringify(oculto));

    const reportado = JSON.parse(await evaluar(cdp, sessionId, `(() => {
      window.game.reportarAvatar('remoto2');
      return JSON.stringify({
        oculto: window.game.renderer.avataresOcultos.has('remoto2'),
        reportes: JSON.parse(localStorage.getItem('mazerpg.reportesAvatar') || '[]')
      });
    })()`));
    if (reportado.oculto && reportado.reportes.some((r) => r.id === 'remoto2')) pase('reportar oculta y deja constancia local');
    else pana('reportar oculta y deja constancia local', JSON.stringify(reportado));

    await evaluar(cdp, sessionId, `document.getElementById('btnAvataresCustom').click()`);
    const final = await evaluar(cdp, sessionId, `window.game.renderer.mostrarAvataresCustom`);
    if (final === false) pase('el toggle vuelve a desactivar');
    else pana('el toggle vuelve a desactivar', String(final));

    console.log(fallos === 0 ? '\nSMOKE_AVATAR_MP_OK' : `\nSMOKE_AVATAR_MP_FALLOS: ${fallos}`);
  } finally {
    try { chrome?.kill('SIGKILL'); } catch {}
    try { preview?.kill('SIGKILL'); } catch {}
    await SLEEP(700);
    try { rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* perfil ocupado por chrome al salir */ }
  }
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
