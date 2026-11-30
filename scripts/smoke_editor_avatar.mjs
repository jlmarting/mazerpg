/**
 * Smoke del editor in-game de avatar (1 cliente, solo).
 *
 * Abre el modal de personaje, abre el editor, pinta un píxel, guarda el sprite,
 * guarda el personaje y comprueba que la apariencia v2 queda en el protagonista
 * y en la sesión persistida. Después recarga y verifica que el localStorage
 * conserva el sprite.
 *
 * Uso: node scripts/smoke_editor_avatar.mjs
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO_PREVIEW = 4320;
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
      fetch(`http://localhost:${puerto}/`).then((r) => {
        if (r.ok) { clearInterval(t); ok(); }
      }).catch(() => {});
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
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-editor-'));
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
    await cdp.comando('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true }, sessionId);

    await esperar(cdp, sessionId, `!!window.game`, 15000, 'window.game expuesto');

    await evaluar(cdp, sessionId, `document.getElementById('btnOpenCharacterModal').click()`);
    await esperar(cdp, sessionId, `document.getElementById('characterModal')?.style.display === 'flex'`, 3000, 'modal de personaje');
    if (await evaluar(cdp, sessionId, `!!document.getElementById('btnEditAvatar')`)) pase('el modal ofrece EDITAR SPRITE');
    else pana('el modal ofrece EDITAR SPRITE');

    await evaluar(cdp, sessionId, `document.getElementById('btnEditAvatar').click()`);
    await esperar(cdp, sessionId, `!!document.querySelector('.editor-avatar-overlay')`, 3000, 'editor abierto');
    const pesoAntes = Number(await evaluar(cdp, sessionId, `parseInt(document.querySelector('.editor-avatar-peso').textContent, 10)`));
    if (pesoAntes === 0) pase('el editor empieza vacío (0 B)');
    else pana('el editor empieza vacío', String(pesoAntes));

    await evaluar(cdp, sessionId, `(() => {
      const c = document.querySelector('.editor-avatar-canvas');
      const r = c.getBoundingClientRect();
      const x = r.left + (1.5 / 32) * r.width;
      const y = r.top + (1.5 / 32) * r.height;
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: 'mouse' }));
      c.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: 'mouse' }));
      return true;
    })()`);
    await SLEEP(200);
    const pesoDespues = Number(await evaluar(cdp, sessionId, `parseInt(document.querySelector('.editor-avatar-peso').textContent, 10)`));
    if (pesoDespues > 0) pase(`pintar píxeles suma peso (${pesoDespues} B)`);
    else pana('pintar píxeles suma peso', String(pesoDespues));

    await evaluar(cdp, sessionId, `document.querySelector('[data-accion="guardar"]').click()`);
    await esperar(cdp, sessionId, `!document.querySelector('.editor-avatar-overlay')`, 3000, 'editor cerrado');
    pase('guardar cierra el editor');

    await evaluar(cdp, sessionId, `document.getElementById('btnSaveCharacter').click()`);
    await SLEEP(400);
    const ap = JSON.parse(await evaluar(cdp, sessionId, `JSON.stringify({
      formato: window.game.protagonista.apariencia.formato,
      frames: Object.keys(window.game.protagonista.apariencia.sprite?.frames || {}).length
    })`));
    if (ap.formato === 2 && ap.frames > 0) pase(`el protagonista lleva apariencia v2 (${ap.frames} frames)`);
    else pana('el protagonista lleva apariencia v2', JSON.stringify(ap));

    await evaluar(cdp, sessionId, `window.game.guardarSesion('solo', null)`);
    const sesion = JSON.parse(await evaluar(cdp, sessionId, `localStorage.getItem('mazeRPG_lastSession')`));
    if (sesion.avatar?.formato === 2 && Object.keys(sesion.avatar.sprite?.frames || {}).length > 0) pase('la sesión guarda el sprite v2');
    else pana('la sesión guarda el sprite v2', JSON.stringify(sesion.avatar));

    await cdp.comando('Page.reload', {}, sessionId);
    await esperar(cdp, sessionId, `!!window.game`, 15000, 'recarga');
    const sesion2 = JSON.parse(await evaluar(cdp, sessionId, `localStorage.getItem('mazeRPG_lastSession')`));
    if (sesion2.avatar?.formato === 2 && sesion2.avatar.sprite?.frames) pase('el sprite sobrevive a la recarga');
    else pana('el sprite sobrevive a la recarga', JSON.stringify(sesion2.avatar));

    console.log(fallos === 0 ? '\nSMOKE_EDITOR_AVATAR_OK' : `\nSMOKE_EDITOR_AVATAR_FALLOS: ${fallos}`);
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
