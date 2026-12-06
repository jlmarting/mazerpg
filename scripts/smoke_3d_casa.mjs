/**
 * Smoke de la casa en 3D (1 cliente, headless) — F5.
 *
 * Arranca en solitario con `?render=3d`, recorre la casa y la parcela con el
 * camino real (`teleportHousing`) y comprueba que el 3D construye lo que el
 * cache 2D pinta plano: muebles con volumen, muros de yeso y fachada.
 *
 * Uso: node scripts/smoke_3d_casa.mjs [--shot] [--keep]
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO = 4324;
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

/** Estado del render de la casa/parcela en este instante. */
const ESTADO = `JSON.stringify((() => {
  const g = window.game;
  const r = g.renderer;
  const nodos = [...r.nodos.values()];
  const casa = nodos.find((n) => n.ambiente === 'casa');
  const exterior = nodos.find((n) => n.ambiente === 'exterior');
  const resumen = (n) => n ? { id: n.grupo.uuid, muebles: n.propsPorTipo?.mueble ?? 0, fachadas: n.propsPorTipo?.fachada ?? 0 } : null;
  return {
    nodo: g.nodoActivo?.id ?? null,
    tipo: g.nodoActivo?.tipo ?? null,
    gen: g.nodoActivo?.gen?.nombre ?? null,
    ambiente: r.ambiente,
    esHost: g.esHost === true,
    mpActivo: g.mpActivo === true,
    ambienteRemoto: g.ambienteRemoto ?? null,
    activoId: g.gestorMundo.nodoActivoId,
    mapaFilas: g.mapaLaberinto.length,
    nodosIds: [...r.nodos.keys()],
    proto: [g.protagonista.fila, g.protagonista.columna],
    casa: resumen(casa),
    exterior: resumen(exterior),
    estilos: typeof r.estadisticas === 'function' ? r.estadisticas().estilosMuros : [],
    stats: typeof r.estadisticas === 'function' ? r.estadisticas() : null,
  };
})())`;

async function main() {
  const preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO), '--strictPort'], {
    cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'], detached: true,
  });
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-3d-casa-'));
  let chrome = null;
  let fallos = 0;
  const pase = (n) => console.log(`  PASS ${n}`);
  const pana = (n, extra = '') => { console.error(`  FALLO ${n} ${extra}`); fallos++; };

  try {
    await esperarPuerto(PUERTO, 'preview');
    chrome = spawn(localizarChromium(), [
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
    const { targetId } = await cdp.comando('Target.createTarget', { url: `http://localhost:${PUERTO}/?render=3d` });
    const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
    await cdp.comando('Runtime.enable', {}, sessionId);
    await cdp.comando('Log.enable', {}, sessionId);

    const errores = [];
    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') errores.push(msg.params.exceptionDetails?.exception?.description || 'excepción');
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errores.push(`[log ${msg.params.entry.url || ''}] ${msg.params.entry.text}`);
    });

    await esperar(cdp, sessionId, `!!window.game && window.game.renderer?.modo === '3d'`, 20000, 'renderer 3D');
    await evaluar(cdp, sessionId, `document.getElementById('btnSolo').click()`);
    await esperar(cdp, sessionId, `document.getElementById('difficultyModal')?.style.display === 'flex'`, 6000, 'modal dificultad');
    await evaluar(cdp, sessionId, `document.querySelector('.diff-btn[data-diff="facil"]').click()`);
    await SLEEP(1200);
    await evaluar(cdp, sessionId, `document.getElementById('housingModal')?.style.display === 'flex' ? document.getElementById('btnHousingUsar')?.click() : null`);
    await esperar(cdp, sessionId, `window.game.motorIniciado === true`, 20000, 'motor');
    // SwiftShader puede bajar de 15 fps al construir la casa; el auto-pausa por
    // FPS bajo congelaría el renderer y el smoke mediría un frame viejo.
    await evaluar(cdp, sessionId, `window.game.FPS_MINIMO = 0; window.game.fpsBajoContador = 0; true`);
    await esperar(cdp, sessionId, `window.game.gestorMundo.nodoActivoId !== ''`, 20000, 'nodo activo');
    await SLEEP(1500);

    const inicial = JSON.parse(await evaluar(cdp, sessionId, ESTADO));
    if (inicial.estilos.includes('ladrillo')) pase('la mazmorra sigue con muros de ladrillo');
    else pana('la mazmorra sigue con muros de ladrillo', JSON.stringify(inicial.estilos));

    // Recorrido real: mazmorra → casa → parcela. `teleportHousing` es ambiguo
    // al salir de la casa (hay dos conectores 'entrada' con el mismo origen),
    // así que la salida a la parcela usa su conector concreto.
    const recorrido = [inicial];
    await evaluar(cdp, sessionId, `window.game.teleportHousing()`);
    await SLEEP(1800);
    recorrido.push(JSON.parse(await evaluar(cdp, sessionId, ESTADO)));
    if (!recorrido.some((e) => e.ambiente === 'casa')) {
      await evaluar(cdp, sessionId, `window.game.teleportHousing()`);
      await SLEEP(1800);
      recorrido.push(JSON.parse(await evaluar(cdp, sessionId, ESTADO)));
    }
    const cruzado = await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const c = [...g.gestorMundo.conectores.values()].find((x) => x.id.startsWith('housing-parcela-casa-') && x.tipo === 'entrada');
      if (!c) return 'sin conector a la parcela';
      g.protagonista.fila = c.filaO;
      g.protagonista.columna = c.columnaO;
      g.protagonista.visualFila = c.filaO;
      g.protagonista.visualColumna = c.columnaO;
      g.atravesarConector(g.protagonista, c);
      return 'ok';
    })()`);
    if (cruzado !== 'ok') pana('cruce a la parcela', String(cruzado));
    await SLEEP(1800);
    recorrido.push(JSON.parse(await evaluar(cdp, sessionId, ESTADO)));
    if (process.argv.includes('--dump')) console.log('  RECORRIDO ' + JSON.stringify(recorrido));

    const casa = recorrido.find((e) => e.ambiente === 'casa');
    const exterior = recorrido.find((e) => e.ambiente === 'exterior');

    if (casa && casa.tipo === 'personal') pase(`host dentro de su casa (${casa.nodo})`);
    else pana('host dentro de su casa', JSON.stringify(recorrido.map((e) => [e.nodo, e.tipo, e.ambiente])));
    if (casa && casa.estilos.includes('yeso')) pase('los muros de la casa usan yeso');
    else pana('los muros de la casa usan yeso', JSON.stringify(casa?.estilos));
    if (casa && casa.casa && casa.casa.muebles >= 3) pase(`muebles con volumen en la casa (${casa.casa.muebles})`);
    else pana('muebles con volumen en la casa', JSON.stringify(casa?.casa));
    if (exterior && exterior.exterior && exterior.exterior.fachadas >= 20) pase(`fachada construida en la parcela (${exterior.exterior.fachadas} props)`);
    else pana('fachada construida en la parcela', JSON.stringify(exterior?.exterior));

    const stats = (casa ?? recorrido[recorrido.length - 1]).stats;
    if (stats && stats.drawCalls > 0 && stats.drawCalls <= 120) pase(`presupuesto en casa (${stats.drawCalls} draw calls, ${stats.triangulos} tri)`);
    else pana('presupuesto en casa', JSON.stringify(stats));
    if (stats && stats.triangulos > 0 && stats.triangulos <= 200000) pase('triángulos dentro de presupuesto');
    else pana('triángulos dentro de presupuesto', String(stats?.triangulos));

    if (process.argv.includes('--shot')) {
      const dir = join(RAIZ, 'test-results');
      mkdirSync(dir, { recursive: true });
      await cdp.comando('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
      await SLEEP(300);
      await evaluar(cdp, sessionId, `window.dispatchEvent(new Event('resize')); window.game.ajustarDimensiones?.(); true`);
      await SLEEP(900);
      const sinNiebla = `window.game.renderer.ajustarNiebla({ noVisto: 0, recordado: 0 }); true`;
      const capturar = async (nombre) => {
        const shot = await cdp.comando('Page.captureScreenshot', { format: 'png' }, sessionId);
        writeFileSync(join(dir, nombre), Buffer.from(shot.data, 'base64'));
        console.log(`  SHOT ${join(dir, nombre)}`);
      };
      // Fachada desde la parcela (estado actual) y luego el interior.
      await capturar('3d-casa-fachada.png');
      const aCasa = await evaluar(cdp, sessionId, `(() => {
        const g = window.game;
        const c = [...g.gestorMundo.conectores.values()].find((x) => x.id.startsWith('housing-parcela-casa-') && x.tipo === 'portal');
        if (!c) return 'sin portal a la casa';
        g.protagonista.fila = c.filaO;
        g.protagonista.columna = c.columnaO;
        g.protagonista.visualFila = c.filaO;
        g.protagonista.visualColumna = c.columnaO;
        g.atravesarConector(g.protagonista, c);
        return 'ok';
      })()`);
      if (aCasa !== 'ok') pana('cruce a la casa para la captura', String(aCasa));
      await SLEEP(2000);
      await evaluar(cdp, sessionId, sinNiebla);
      await SLEEP(700);
      await capturar('3d-casa-interior.png');
    }

    const limpios = errores.filter((e) => !/favicon|WebGL|GPU stall|SwiftShader/i.test(e));
    if (limpios.length === 0) pase('sin errores de consola');
    else pana('sin errores de consola', limpios.slice(0, 3).join(' | '));
  } catch (e) {
    pana('ejecución', e.message);
  } finally {
    if (!KEEP) {
      try { chrome?.kill('SIGKILL'); } catch { /* ya cerrado */ }
      try { process.kill(-preview.pid, 'SIGKILL'); } catch { /* ya cerrado */ }
      try { rmSync(perfil, { recursive: true, force: true }); } catch { /* chrome aún cerrando */ }
    }
  }

  console.log(`\n[smoke3d_casa] ${fallos === 0 ? 'TODO VERDE' : fallos + ' FALLO(S)'}`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => { console.error('[smoke3d_casa] error fatal:', e); process.exit(1); });
