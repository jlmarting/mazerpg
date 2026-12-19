/**
 * Smoke de la aventura 3D (headless, sobre `dist/`).
 *
 * Comprueba el flujo completo: carga, editor de avatar, entrada al laberinto,
 * movimiento, cambio de cámara, cronómetro, salida y mapa final. Usa CDP como
 * el resto de smokes del repo; si no hay Chromium de Playwright, cae a Brave.
 *
 * Uso: node scripts/smoke_aventura3d.mjs [--keep]
 *
 * Navegador: SMOKE_BROWSER=<ruta> fuerza un Chromium concreto; si no, se
 * prueban el de Playwright, Brave y los del sistema.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO = 4319;
const SLEEP = (ms) => new Promise((r) => setTimeout(r, ms));
const KEEP = process.argv.includes('--keep');
const CAPTURAS = process.env.CAPTURAS_DIR || '/tmp/opencode/capturas-aventura3d';

function localizarNavegador() {
  const forzado = process.env.SMOKE_BROWSER;
  if (forzado) {
    if (existsSync(forzado) && spawnSync(forzado, ['--version'], { stdio: 'ignore' }).status === 0) {
      return forzado;
    }
    throw new Error(`SMOKE_BROWSER=${forzado} no es un navegador ejecutable`);
  }
  const candidatos = [
    join(process.env.HOME || '', '.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell'),
    join(process.env.HOME || '', '.cache/ms-playwright/chromium-1248/chrome-linux64/chrome'),
    '/opt/brave.com/brave/brave',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  for (const ruta of candidatos) {
    if (existsSync(ruta) && spawnSync(ruta, ['--version'], { stdio: 'ignore' }).status === 0) return ruta;
  }
  throw new Error('no se encontró un navegador Chromium (Playwright, Brave o del sistema)');
}

function esperarPuerto(puerto, etiqueta) {
  return new Promise((ok, fallo) => {
    let intentos = 120;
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
    await SLEEP(200);
  }
  throw new Error(`timeout: ${etiqueta}`);
}

async function captura(cdp, sesion, nombre) {
  const shot = await cdp.comando('Page.captureScreenshot', { format: 'png' }, sesion);
  mkdirSync(CAPTURAS, { recursive: true });
  writeFileSync(join(CAPTURAS, `${nombre}.png`), Buffer.from(shot.data, 'base64'));
}

async function main() {
  const servidor = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO), '--strictPort'], {
    cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'], detached: true,
  });
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-aventura3d-'));
  let navegador = null;
  let fallos = 0;
  let total = 0;

  const pase = (n) => { total++; console.log(`  PASS ${n}`); };
  const pana = (n, extra = '') => { total++; fallos++; console.error(`  FALLO ${n} ${extra}`); };
  const comprobar = (cond, n, extra = '') => (cond ? pase(n) : pana(n, extra));

  try {
    await esperarPuerto(PUERTO, 'preview');

    const binarioNavegador = localizarNavegador();
    console.log(`  navegador: ${binarioNavegador}`);
    navegador = spawn(binarioNavegador, [
      '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      `--user-data-dir=${perfil}`, '--remote-debugging-port=0', 'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    const wsUrl = await new Promise((ok, fallo) => {
      let buf = '';
      const t = setTimeout(() => fallo(new Error('DevTools no anunció endpoint')), 20000);
      navegador.stderr.on('data', (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(t); ok(m[1]); }
      });
    });

    const inicio = Date.now();
    const cdp = new Cdp(await conectarWs(wsUrl));
    const { targetId } = await cdp.comando('Target.createTarget', {
      url: `http://localhost:${PUERTO}/aventura3d.html?debug=1&seed=1234&cam=tercera`,
    });
    const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
    await cdp.comando('Runtime.enable', {}, sessionId);
    await cdp.comando('Log.enable', {}, sessionId);
    await cdp.comando('Page.enable', {}, sessionId);

    const errores = [];
    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        errores.push(msg.params.exceptionDetails?.exception?.description || 'excepción');
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        const url = msg.params.entry.url || '';
        if (!url.includes('favicon')) errores.push(`[log] ${msg.params.entry.text} ${url}`);
      }
    });

    await esperar(cdp, sessionId, `!!window.__aventura3d`, 30000, 'app');
    const cargaMs = Date.now() - inicio;

    const lienzo = await evaluar(cdp, sessionId, `(() => {
      const c = document.getElementById('lienzo');
      const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
      return { canvas: !!c, gl: !!gl, w: c?.width ?? 0, h: c?.height ?? 0 };
    })()`);
    comprobar(lienzo.canvas && lienzo.gl && lienzo.w > 0 && lienzo.h > 0, 'canvas WebGL vivo');

    const inicial = JSON.parse(await evaluar(cdp, sessionId, `JSON.stringify({
      estado: __aventura3d.estado, semilla: __aventura3d.semilla,
      cam: __aventura3d.modoCamara, editor: !!document.querySelector('#editor .av-boton.principal'),
      tiempo: __aventura3d.tiempoMs,
    })`));
    comprobar(inicial.estado === 'personalizando', 'arranca en personalización de avatar');
    comprobar(inicial.editor && inicial.semilla === 1234, 'el editor ofrece entrar y respeta la semilla', JSON.stringify(inicial));
    comprobar(inicial.tiempo === 0, 'el cronómetro no corre antes de moverse');

    await captura(cdp, sessionId, '01-editor');

    await evaluar(cdp, sessionId, `document.querySelector('#editor .av-boton.principal').click()`);
    await esperar(cdp, sessionId, `__aventura3d.estado === 'jugando'`, 8000, 'entrar');
    pase('ENTRAR lleva al laberinto');

    await esperar(cdp, sessionId, `__aventura3d.frames > 20`, 30000, 'primeros fotogramas');
    await captura(cdp, sessionId, '02-tercera-persona');

    const antes = JSON.parse(await evaluar(cdp, sessionId, `JSON.stringify(__aventura3d.posicion)`));
    const framesAntes = await evaluar(cdp, sessionId, `__aventura3d.frames`);
    await cdp.comando('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 }, sessionId);
    await esperar(cdp, sessionId, `__aventura3d.frames > ${framesAntes + 30}`, 40000, '30 fotogramas en movimiento');
    await cdp.comando('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 }, sessionId);
    const despues = JSON.parse(await evaluar(cdp, sessionId, `JSON.stringify(__aventura3d.posicion)`));
    const avanzado = Math.hypot(despues.x - antes.x, despues.z - antes.z);
    comprobar(avanzado > 0.2, 'W mueve al jugador', `avance=${avanzado.toFixed(3)}`);

    const tiempo1 = await evaluar(cdp, sessionId, `__aventura3d.tiempoMs`);
    comprobar(tiempo1 > 0, 'el cronómetro arranca con el primer movimiento', `t=${tiempo1}`);

    await cdp.comando('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }, sessionId);
    await cdp.comando('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }, sessionId);
    await esperar(cdp, sessionId, `__aventura3d.estado === 'pausa'`, 6000, 'pausa');
    const pausa1 = await evaluar(cdp, sessionId, `__aventura3d.tiempoMs`);
    await SLEEP(700);
    const pausa2 = await evaluar(cdp, sessionId, `__aventura3d.tiempoMs`);
    comprobar(pausa1 === pausa2, 'la pausa detiene el cronómetro', `${pausa1} vs ${pausa2}`);
    await evaluar(cdp, sessionId, `document.getElementById('btn-reanudar').click()`);
    await esperar(cdp, sessionId, `__aventura3d.estado === 'jugando'`, 6000, 'reanudar');

    const camAntes = await evaluar(cdp, sessionId, `__aventura3d.modoCamara`);
    await cdp.comando('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyV', key: 'v', windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86 }, sessionId);
    await cdp.comando('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyV', key: 'v', windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86 }, sessionId);
    await SLEEP(600);
    const camDespues = await evaluar(cdp, sessionId, `__aventura3d.modoCamara`);
    comprobar(camAntes !== camDespues, 'V alterna primera y tercera persona', `${camAntes} → ${camDespues}`);
    await captura(cdp, sessionId, '03-primera-persona');

    const fps = await evaluar(cdp, sessionId, `__aventura3d.fps`);
    const draw = await evaluar(cdp, sessionId, `__aventura3d.drawCalls`);
    comprobar(fps >= 5, 'el bucle reporta FPS (software en headless)', `fps=${Number(fps).toFixed(0)}`);
    comprobar(draw <= 150, 'draw calls dentro del presupuesto', `draw=${draw}`);

    await evaluar(cdp, sessionId, `__aventura3d.irASalida(); true`);
    await esperar(cdp, sessionId, `__aventura3d.estado === 'victoria'`, 6000, 'victoria');
    pase('llegar a la salida dispara la victoria');

    const tiempoFinal1 = await evaluar(cdp, sessionId, `__aventura3d.tiempoMs`);
    await SLEEP(700);
    const tiempoFinal2 = await evaluar(cdp, sessionId, `__aventura3d.tiempoMs`);
    comprobar(tiempoFinal1 === tiempoFinal2, 'el cronómetro se detiene al ganar', `${tiempoFinal1} vs ${tiempoFinal2}`);

    const victoria = JSON.parse(await evaluar(cdp, sessionId, `JSON.stringify({
      visible: document.getElementById('victoria').classList.contains('visible'),
      texto: document.getElementById('victoria-tiempo').textContent,
      mapa: !!document.getElementById('mapa-victoria'),
    })`));
    comprobar(victoria.visible && /^\d{2}:\d{2}\.\d{2}$/.test(victoria.texto || ''), 'superposición de victoria con tiempo', JSON.stringify(victoria));
    await captura(cdp, sessionId, '04-victoria');

    await evaluar(cdp, sessionId, `document.getElementById('btn-mapa').click()`);
    await SLEEP(400);
    const mapa = await evaluar(cdp, sessionId, `(() => {
      const c = document.getElementById('mapa-victoria');
      return { visible: !c.hidden, w: c.width, h: c.height };
    })()`);
    comprobar(mapa.visible && mapa.w > 0 && mapa.h > 0, 'el mapa final se dibuja', JSON.stringify(mapa));
    await captura(cdp, sessionId, '05-mapa');

    comprobar(errores.length === 0, 'sin errores de consola', errores.join(' | ').slice(0, 400));
    comprobar(cargaMs <= 15000, 'la página está lista en un tiempo razonable', `${cargaMs} ms (headless)`);

    console.log(`\n${total - fallos}/${total} PASS`);
  } catch (error) {
    console.error(error);
    fallos++;
  } finally {
    if (navegador && !KEEP) navegador.kill('SIGKILL');
    if (servidor && !KEEP) {
      try { process.kill(-servidor.pid, 'SIGKILL'); } catch { servidor.kill('SIGKILL'); }
    }
    if (!KEEP) {
      try {
        rmSync(perfil, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      } catch {
        // El navegador puede seguir escribiendo en el perfil al salir.
      }
    }
  }

  process.exit(fallos > 0 ? 1 : 0);
}

main();
