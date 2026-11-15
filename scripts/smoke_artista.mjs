/**
 * Smoke headless del editor Artista (ronda 20261016a) sobre dist/.
 *
 * Arranca vite preview y conduce /artista.html vía CDP (chrome-headless-shell
 * de ~/.cache/ms-playwright, mismo mecanismo que smoke_headless.mjs).
 *
 * Cubre:
 *   - arranque sin excepciones (el constructor muerto a mitad de wire() de v0)
 *   - paleta construida (swatches)
 *   - pintado de cero (pointerdown sobre el lienzo deja pixel no transparente)
 *   - abrir hoja del juego (players.png + sprites.json) y editar un frame real
 *   - export hoja editada disponible (botón presente) y status con contexto
 *   - T3: modo pieza (fantasma del frame base, captura de frame, export v2 con contrato)
 *
 * Uso: node scripts/smoke_artista.mjs [--keep]
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO_PREVIEW = 4317;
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
      fetch(`http://localhost:${puerto}/artista.html`).then((r) => {
        if (r.ok) { clearInterval(t); ok(); }
      }).catch(() => {});
      if (intentos-- <= 0) { clearInterval(t); fallo(new Error('preview no responde')); }
    }, 250);
  });
}

function conectarWs(url) {
  const websockets = join(RAIZ, 'node_modules/.pnpm');
  const paquete = readdirSync(websockets).find((d) => d.startsWith('faye-websocket@'));
  if (!paquete) throw new Error('faye-websocket no encontrado');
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
    this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = [];
    this.ws.on('message', (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { ok, fallo } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? fallo(new Error(`${msg.error.message}`)) : ok(msg.result);
      } else { for (const l of this.listeners) l(msg); }
    });
  }
  comando(metodo, params = {}, sesion = null) {
    const id = ++this.id;
    return new Promise((ok, fallo) => {
      this.pending.set(id, { ok, fallo });
      this.ws.send(JSON.stringify({ id, method: metodo, params, sessionId: sesion || undefined }));
    });
  }
  on(l) { this.listeners.push(l); }
}

const SLEEP = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluar(cdp, sesion, expr) {
  const r = await cdp.comando('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sesion);
  if (r.exceptionDetails) throw new Error(`eval fallo: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
  return r.result?.value;
}

async function esperar(cdp, sesion, condicion, ms, etiqueta) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await evaluar(cdp, sesion, condicion)) return true;
    await SLEEP(250);
  }
  throw new Error(`timeout esperando: ${etiqueta}`);
}

async function main() {
  const chromium = localizarChromium();
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-artista-'));
  let fallos = 0;
  let pases = 0;
  const pase = (nombre) => { console.log(`  PASS ${nombre}`); pases++; };
  const pana = (nombre, extra = '') => { console.error(`  FALLO ${nombre} ${extra}`); fallos++; };
  const ok1 = (cond, nombre, extra = '') => cond ? pase(nombre) : pana(nombre, extra);

  const preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO_PREVIEW), '--strictPort'], {
    cwd: RAIZ, stdio: ['ignore', 'ignore', 'ignore'], detached: true,
  });
  try {
    await esperarPreview(PUERTO_PREVIEW);
    const chrome = spawn(chromium, [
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
    const excepciones = [];
    const { targetId } = await cdp.comando('Target.createTarget', { url: `http://localhost:${PUERTO_PREVIEW}/artista.html` });
    const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
    await cdp.comando('Runtime.enable', {}, sessionId);
    await cdp.comando('Page.enable', {}, sessionId);
    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        excepciones.push(`${d.text} ${d.exception?.description || ''}`);
      }
    });

    await SLEEP(2000);
    excepciones.length === 0 ? pase('arranque sin excepciones') : pana('arranque sin excepciones', JSON.stringify(excepciones));

    const swatches = await evaluar(cdp, sessionId, `document.querySelectorAll('.swatch').length`);
    swatches >= 40 ? pase(`paleta construida (${swatches} tonos)`) : pana('paleta construida', `solo ${swatches}`);

    // pintar de cero: pointerdown en la celda (5,5) del lienzo
    const pintado = await evaluar(cdp, sessionId, `(async () => {
      const c = document.getElementById('editorCanvas');
      const r = c.getBoundingClientRect();
      const cx = r.left + ((5.5 + 0)) / 32 * r.width;
      const cy = r.top + 5.5 / 32 * r.height;
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      const ctx = c.getContext('2d');
      const px = ctx.getImageData(Math.floor(5.5 * c.width / 32), Math.floor(5.5 * c.height / 32), 1, 1).data;
      return px[3] > 0;
    })()`);
    pintado ? pase('pintado de cero deja pixel opaco') : pana('pintado de cero');

    // abrir hoja del juego y editar un frame real
    await evaluar(cdp, sessionId, `document.querySelectorAll('#selHoja option')[0].value == 'players' && document.getElementById('btnAbrirHoja').click()`);
    await esperar(cdp, sessionId, `document.querySelectorAll('#listaFramesHoja .mini').length > 10`, 8000, 'frames de la hoja listados');
    await evaluar(cdp, sessionId, `document.querySelectorAll('#listaFramesHoja .mini')[0].click()`);
    const contexto = await evaluar(cdp, sessionId, `document.getElementById('status').textContent`);
    /explorador:.*idle/.test(contexto) ? pase(`frame de hoja cargado (${contexto.trim().slice(0, 50)}…)`) : pana('frame de hoja cargado', contexto);
    const opacos = await evaluar(cdp, sessionId, `(async () => {
      const c = document.getElementById('editorCanvas');
      const r = c.getBoundingClientRect();
      const ctx = c.getContext('2d');
      let total = 0;
      for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) {
        const px = ctx.getImageData(Math.floor((x + 0.5) * c.width / 32), Math.floor((y + 0.5) * c.height / 32), 1, 1).data;
        if (px[3] > 0) total++;
      }
      return total;
    })()`);
    opacos > 50 ? pase(`frame real del base visible en el lienzo (${opacos} px opacos)`) : pana('frame real del base visible en el lienzo', `${opacos} px`);
    const ctx2 = await evaluar(cdp, sessionId, `(async () => {
      const c = document.getElementById('editorCanvas');
      const r = c.getBoundingClientRect();
      const cx = r.left + 10.5 / 32 * r.width;
      const cy = r.top + 10.5 / 32 * r.height;
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      const ctx = c.getContext('2d');
      const px = ctx.getImageData(Math.floor(10.5 * c.width / 32), Math.floor(10.5 * c.height / 32), 1, 1).data;
      return px[3] > 0;
    })()`);
    ctx2 ? pase('edición sobre frame de hoja pinta') : pana('edición sobre frame de hoja');
    const marcoBoton = await evaluar(cdp, sessionId, `!!document.getElementById('btnExportarHojaEditada')`);
    ok1(marcoBoton, 'export hoja editada disponible');
    const zonas = await evaluar(cdp, sessionId, `JSON.stringify([document.getElementById('lienzoZone').offsetWidth, document.getElementById('hojaZone').offsetWidth])`);
    const [wLienzo, wHoja] = JSON.parse(zonas);
    ok1(wLienzo > 200 && wHoja > 250, `paneles redimensionables presentes (lienzo ${wLienzo}px, hoja ${wHoja}px)`);

    // ajuste de rects: arrastrar el rect activo (coordenadas reales desde ajusteOut)
    await esperar(cdp, sessionId, `document.getElementById('ajusteOut').textContent.includes('idle_0')`, 4000, 'rect activo dibujado en ajusteOut');
    const arr = await evaluar(cdp, sessionId, `(async () => {
      const m = document.getElementById('ajusteOut').textContent.match(/\\(x=(-?\\d+), y=(-?\\d+), (\\d+)×(\\d+)\\)/);
      if (!m) return 'sin rect activo';
      const rx = Number(m[1]), ry = Number(m[2]), rw = Number(m[3]), rh = Number(m[4]);
      const v = document.getElementById('hojaView');
      const r = v.getBoundingClientRect();
      const zoom = Number(document.getElementById('selZoomHoja').value);
      const attrPx = (hx, hy) => ({ clientX: r.left + hx * zoom * r.width / v.width, clientY: r.top + hy * zoom * r.height / v.height });
      const a = attrPx(rx + rw / 2, ry + rh / 2); const b = attrPx(rx + rw / 2 + 24, ry + rh / 2);
      v.dispatchEvent(new PointerEvent('pointerdown', { clientX: a.clientX, clientY: a.clientY, button: 0, bubbles: true }));
      v.dispatchEvent(new PointerEvent('pointermove', { clientX: b.clientX, clientY: b.clientY, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      return document.getElementById('ajusteOut').textContent;
    })()`);
    const xEsperada = (arr.match(/\(x=(-?\d+)/) || [])[1];
    arr.startsWith('OK idle_0') && xEsperada !== undefined ? pase(`arrastre de rect escribe en config (${arr.trim()})`) : pana('arrastre de rect escribe en config', `salida del drag: «${arr}»`);
    const rects24 = await evaluar(cdp, sessionId, `(async () => {
      const minis = document.querySelectorAll('#listaFramesHoja .mini').length;
      const out = document.getElementById('ajusteOut').textContent;
      return minis;
    })()`);
    ok1(rects24 > 10, `miniaturas re-sliceadas tras el ajuste (${rects24} minis)`);

    // --- capas y selección (T2.5) sobre un frame libre ---
    await evaluar(cdp, sessionId, `document.getElementById('btnCargarEnLibres').click()`);
    await esperar(cdp, sessionId, `document.querySelectorAll('#listaCapas > div').length === 1`, 4000, 'frame libre con capa base');
    ok1(true, 'frame libre con capa base (1)');
    const marca = await evaluar(cdp, sessionId, `(async () => {
      const c = document.getElementById('editorCanvas');
      const r = c.getBoundingClientRect();
      const ev = (x, y, tipo) => c.dispatchEvent(new PointerEvent(tipo, { clientX: r.left + x * r.width / 32, clientY: r.top + y * r.height / 32, button: 0, bubbles: true }));
      document.getElementById('btnSeleccion').click();
      ev(10, 10, 'pointerdown'); ev(15, 15, 'pointermove'); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      return document.getElementById('status').textContent;
    })()`);
    /selección \(10, 10, 6×6\)/.test(marca) ? pase(`marquee de selección (${marca.trim()})`) : pana('marquee de selección', marca);
    await evaluar(cdp, sessionId, `document.getElementById('btnSeleccionACapa').click()`);
    const capas2 = await evaluar(cdp, sessionId, `document.querySelectorAll('#listaCapas > div').length`);
    ok1(capas2 === 2, `selección → capa nueva (capas: ${capas2})`);
    const arrastrada = await evaluar(cdp, sessionId, `(async () => {
      const c = document.getElementById('editorCanvas');
      const r = c.getBoundingClientRect();
      const ev = (x, y, tipo) => c.dispatchEvent(new PointerEvent(tipo, { clientX: r.left + x * r.width / 32, clientY: r.top + y * r.height / 32, button: 0, bubbles: true }));
      ev(12, 12, 'pointerdown'); ev(14, 14, 'pointermove'); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      const s1 = document.getElementById('status').textContent;
      ev(13, 13, 'pointerdown'); ev(10, 8, 'pointermove'); ev(9, 7, 'pointermove');
      const s2 = document.getElementById('status').textContent;
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      return JSON.stringify({ s1, s2, s3: document.getElementById('status').textContent, herramienta: document.getElementById('btnSeleccion').className });
    })()`);
    /selección movida/.test(arrastrada) ? pase(`traslado de selección arrastrando (${arrastrada.trim().slice(0, 52)}…)`) : pana('traslado de selección', arrastrada);
    await evaluar(cdp, sessionId, `document.getElementById('btnAplanar').click()`);
    const capas1 = await evaluar(cdp, sessionId, `document.querySelectorAll('#listaCapas > div').length`);
    ok1(capas1 === 1, `aplanar compone las capas en el orden actual (capas: ${capas1})`);

    // --- T3: modo pieza (fantasma + captura + export con contrato) ---
    const entraPieza = await evaluar(cdp, sessionId, `(async () => {
      document.getElementById('btnLapiz').click();
      document.querySelectorAll('#listaFramesHoja .mini')[1].click();
      document.getElementById('inpPiezaClave').value = 'peinado-test';
      document.getElementById('btnModoPieza').click();
      return document.getElementById('status').textContent;
    })()`);
    /pieza «peinado-test»/.test(entraPieza) && /pintando sobre el fantasma/.test(entraPieza)
      ? pase(`modo pieza sobre frame de hoja (${entraPieza.trim().slice(0, 60)}…)`)
      : pana('modo pieza sobre frame de hoja', entraPieza);
    const fantasma = await evaluar(cdp, sessionId, `(async () => {
      const c = document.getElementById('editorCanvas');
      const ctx = c.getContext('2d');
      let total = 0;
      for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) {
        const px = ctx.getImageData(Math.floor((x + 0.5) * c.width / 32), Math.floor((y + 0.5) * c.height / 32), 1, 1).data;
        if (px[3] > 0) total++;
      }
      return total;
    })()`);
    ok1(fantasma > 50, `fantasma del frame base visible bajo la pieza (${fantasma} px con alpha)`);
    const captura = await evaluar(cdp, sessionId, `(async () => {
      const c = document.getElementById('editorCanvas');
      const r = c.getBoundingClientRect();
      const cx = r.left + 6.5 / 32 * r.width;
      const cy = r.top + 6.5 / 32 * r.height;
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      document.getElementById('btnModoPieza').click();
      return document.querySelectorAll('#listaPiezasFrames .mini').length;
    })()`);
    ok1(captura === 1, `pintar en modo pieza captura el frame (minis: ${captura})`);
    const exportPiezas = await evaluar(cdp, sessionId, `(async () => {
      document.getElementById('btnExportarPiezas').click();
      const u = window.__piezasV2Ultimo;
      return JSON.stringify({
        out: document.getElementById('piezaOut').textContent,
        errores: u ? u.errores.length : -1,
        filas: u ? u.filas : 0,
        version: u ? u.doc.version : 0,
        variantes: u ? Object.keys(u.doc.variantes) : [],
      });
    })()`);
    const piezaRes = JSON.parse(exportPiezas);
    ok1(piezaRes.errores === 0 && piezaRes.filas >= 1 && piezaRes.version === 2,
      `export de piezas v2 pasa el contrato (${piezaRes.filas} filas, ${piezaRes.errores} errores)`);
    ok1(piezaRes.variantes.includes('peinado-test'), `la variante exportada es la editada (${piezaRes.variantes.join(', ')})`);
    ok1(piezaRes.out.startsWith('✓'), `piezaOut confirma la descarga (${piezaRes.out.slice(0, 60)}…)`);

    console.log(fallos === 0 ? `[smoke_artista] ${pases}/${pases} en verde` : `[smoke_artista] ${fallos} fallos`);
  } finally {
    try { process.kill(-preview.pid); } catch {}
    rmSync(perfil, { recursive: true, force: true });
  }
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => { console.error('[smoke_artista] error:', e.message); process.exit(2); });