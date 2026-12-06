/**
 * Smoke del modo 3D cenital (1 cliente, headless) sobre `dist/`.
 *
 * Carga el juego con `?render=3d`, arranca una partida en solitario y
 * comprueba que el renderer 3D está realmente activo, que la escena tiene
 * suelo y muros, que el jugador se mueve y que no hay errores de consola.
 *
 * Uso: node scripts/smoke_3d.mjs [--keep]
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO = 4317;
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
  throw new Error('chrome headless no encontrado en ~/.cache/ms-playwright');
}

function esperarPreview(puerto, intentos = 80) {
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
    import('node:fs').then(({ readdirSync }) => {
      const base = join(RAIZ, 'node_modules/.pnpm');
      const paquete = readdirSync(base).find((d) => d.startsWith('faye-websocket@'));
      if (!paquete) return fallo(new Error('faye-websocket no encontrado'));
      const ruta = 'file://' + join(base, paquete, 'node_modules/faye-websocket/lib/faye/websocket.js');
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
    ws.on('message', (e) => {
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
    await SLEEP(250);
  }
  throw new Error(`timeout esperando: ${etiqueta}`);
}

async function main() {
  let fallos = 0;
  const pase = (n) => console.log(`  PASS ${n}`);
  const pana = (n, extra = '') => { console.error(`  FALLO ${n} ${extra}`); fallos++; };

  const preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO), '--strictPort'], {
    cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  });
  await esperarPreview(PUERTO);
  console.log(`[smoke3d] dist servido en http://localhost:${PUERTO}/`);

  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-3d-'));
  const chrome = spawn(localizarChromium(), [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    `--user-data-dir=${perfil}`,
    '--remote-debugging-port=0',
    'about:blank',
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
  await cdp.comando('Page.enable', {}, sessionId);
  await cdp.comando('Log.enable', {}, sessionId);

  const excepciones = [];
  const consola = [];
  cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.consoleAPICalled') {
      consola.push(`[${msg.params.type}] ${(msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ')}`);
    }
    if (msg.method === 'Runtime.exceptionThrown') excepciones.push(msg.params.exceptionDetails?.exception?.description || 'excepción');
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') excepciones.push(`[log] ${msg.params.entry.text}`);
  });

  try {
    await esperar(cdp, sessionId, `!!window.game`, 15000, 'window.game');
    await esperar(cdp, sessionId, `window.game.renderer?.modo === '3d'`, 15000, 'renderer 3D cargado');
    pase('el modo 3D se activa con ?render=3d');

    const gl = await evaluar(cdp, sessionId, `!!document.getElementById('mazeCanvas').getContext('webgl2')`);
    if (gl) pase('contexto webgl2 disponible'); else pana('contexto webgl2 disponible');

    await evaluar(cdp, sessionId, `document.getElementById('btnSolo').click()`);
    await esperar(cdp, sessionId, `document.getElementById('difficultyModal')?.style.display === 'flex'`, 6000, 'modal dificultad');
    await evaluar(cdp, sessionId, `document.querySelector('.diff-btn[data-diff="facil"]').click()`);
    await esperar(cdp, sessionId, `window.game.motorIniciado === true`, 15000, 'motor iniciado');
    // SwiftShader puede bajar de 15 fps al cruzar una costura y el auto-pausa
    // por fps congelaría el bucle: el movimiento se encola y nunca se aplica.
    await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      g.FPS_MINIMO = 0;
      g.fpsBajoContador = 0;
      if (g.juegoPausado && g.reanudarJuego) g.reanudarJuego();
      return true;
    })()`);
    await esperar(cdp, sessionId, `window.game.gestorMundo.nodoActivoId !== ''`, 15000, 'nodo activo');
    await SLEEP(1200);

    const hud = await evaluar(cdp, sessionId, `(() => { const h = document.getElementById('hudCanvas'); const m = document.getElementById('mazeCanvas'); return { w: h.width, h: h.height, mw: m.width, mh: m.height, display: getComputedStyle(h).display }; })()`);
    if (hud.w === hud.mw && hud.h === hud.mh) pase(`overlay HUD alineado (${hud.w}x${hud.h})`);
    else pana('overlay HUD alineado', JSON.stringify(hud));
    if (hud.display !== 'none') pase('overlay HUD visible en partida'); else pana('overlay HUD visible en partida');

    const escena = await evaluar(cdp, sessionId, `(() => {
      const r = window.game.renderer;
      const nodos = r.nodos ? r.nodos.size : -1;
      let muros = 0; let tris = 0; let suelos = 0;
      if (r.nodos) for (const [, n] of r.nodos) {
        if (n.suelo) suelos++;
        if (n.muros) { muros++; const g = n.muros.geometry; tris += g.index ? g.index.count / 3 : 0; }
      }
      const calls = r.webgl ? r.webgl.info.render.calls : -1;
      const entidades = r.entidades ? r.entidades.size : -1;
      let cerca = null;
      if (r.nodoActivo && r.nodoActivo.suelo) {
        const n = r.nodoActivo; const p = window.game.protagonista;
        const pos = n.suelo.geometry.attributes.position.array;
        const col = n.suelo.geometry.attributes.color.array;
        const px = p.visualColumna + 0.5, pz = p.visualFila + 0.5;
        let best = 0, bd = 1e9;
        for (let i = 0; i < pos.length; i += 3) { const d = (pos[i]-px)**2 + (pos[i+2]-pz)**2; if (d < bd) { bd = d; best = i; } }
        const celda = n.celdas[Math.round(p.visualFila)]?.[Math.round(p.visualColumna)];
        cerca = { f: p.fila, c: p.columna, ultimo: celda?.ultimoAvistamiento, visitada: celda?.visitada, color: [col[best], col[best+1], col[best+2]], dist: Math.sqrt(bd) };
      }
      const detalle = r.nodos ? [...r.nodos].map(([id, n]) => {
        const ps = n.propsSolidos;
        const colores = ps ? Array.from(ps.geometry.getAttribute('color').array.slice(0, 6)) : null;
        let sueloMax = -1; let sueloMedia = -1;
        if (n.suelo) {
          const arr = n.suelo.geometry.getAttribute('color')?.array;
          if (arr) { let suma = 0; sueloMax = 0; for (let i = 0; i < arr.length; i++) { suma += arr[i]; if (arr[i] > sueloMax) sueloMax = arr[i]; } sueloMedia = suma / arr.length; }
        }
        return { id, ambiente: n.ambiente, nivel: n.nivel, filas: n.filas, columnas: n.columnas, niebla: !!n.niebla, muros: !!n.muros, props: ps ? ps.geometry.getAttribute('position').count : 0, colores, sueloMax, sueloMedia, pos: n.grupo.position.toArray() };
      }) : [];
      return { nodos, muros, suelos, tris, calls, entidades, detalle, cerca };
    })()`);
    if (process.argv.includes('--dump')) console.log('  DUMP ' + JSON.stringify(escena.detalle));
    if (process.argv.includes('--dump')) console.log('  CERCA ' + JSON.stringify(escena.cerca));
    if (escena.nodos >= 1) pase(`escena con ${escena.nodos} nodo(s)`); else pana('escena con nodos', JSON.stringify(escena));
    if (escena.suelos >= 1) pase('suelo texturizado presente'); else pana('suelo texturizado presente');
    if (escena.muros >= 1 && escena.tris > 100) pase(`muros extruidos (${escena.tris} triángulos)`); else pana('muros extruidos', JSON.stringify(escena));
    if (escena.calls > 0 && escena.calls <= 120) pase(`draw calls dentro de presupuesto (${escena.calls})`); else pana('draw calls', String(escena.calls));
    if (escena.entidades >= 1) pase(`entidades en escena (${escena.entidades})`); else pana('entidades en escena', JSON.stringify(escena));

    // F4: cruzar una costura deja un vecino real en `hot` y nodos en `lod`,
    // que es donde el plan de niveles (y la niebla horneada) se ejercita.
    const costura = await evaluar(cdp, sessionId, `JSON.stringify((() => {
      const g = window.game;
      const c = [...g.gestorMundo.conectores.values()].find((x) => x.id === 'conector-zona-abierto-1');
      if (!c) return null;
      g.protagonista.fila = c.filaO;
      g.protagonista.columna = c.columnaO;
      g.protagonista.visualFila = c.filaO;
      g.protagonista.visualColumna = c.columnaO;
      return { lado: c.lado, filaO: c.filaO, columnaO: c.columnaO };
    })())`);
    if (costura) {
      const info = JSON.parse(costura);
      const tecla = info.lado === 'oeste' ? 'ArrowLeft'
        : info.lado === 'sur' ? 'ArrowDown'
          : info.lado === 'norte' ? 'ArrowUp'
            : 'ArrowRight';
      for (let intento = 0; intento < 8; intento++) {
        await evaluar(cdp, sessionId, `window.dispatchEvent(new KeyboardEvent('keydown', { key: '${tecla}' }))`);
        await SLEEP(450);
        if (await evaluar(cdp, sessionId, `window.game.nodoActivo?.id === 'zona-abierto-1'`)) break;
      }
    }
    await SLEEP(1400);

    // F4: presupuesto medible y niveles de streaming en la escena 3D.
    const presupuesto = await evaluar(cdp, sessionId, `(() => {
      const r = window.game.renderer;
      const s = window.game.streamingActual;
      const nodos = r.nodos ? [...r.nodos].map(([id, n]) => ({
        id, nivel: n.nivel, niebla: n.niebla, fogables: n.fogables.length,
        sueloPlano: n.suelo?.geometry?.type === 'PlaneGeometry',
      })) : [];
      return {
        stats: typeof r.estadisticas === 'function' ? r.estadisticas() : null,
        nodos,
        seleccion: s ? { hot: s.hot.length, lod: s.lod.length, cold: s.cold.length } : null,
      };
    })()`);
    if (process.argv.includes('--dump')) console.log('  NIVELES ' + JSON.stringify(presupuesto.nodos));
    const st = presupuesto.stats;
    if (st) pase('estadisticas de presupuesto disponibles');
    else pana('estadisticas de presupuesto disponibles', 'renderer.estadisticas() no existe');
    if (st && st.drawCalls > 0 && st.drawCalls <= 120) pase(`presupuesto draw calls (${st.drawCalls})`);
    else pana('presupuesto draw calls', String(st?.drawCalls));
    if (st && st.triangulos > 0 && st.triangulos <= 200000) pase(`presupuesto triángulos (${st.triangulos})`);
    else pana('presupuesto triángulos', String(st?.triangulos));
    if (st && st.texturasMB >= 0 && st.texturasMB <= 96) pase(`presupuesto texturas (${st.texturasMB} MB)`);
    else pana('presupuesto texturas', String(st?.texturasMB));

    const sel = presupuesto.seleccion;
    if (sel && presupuesto.nodos.length === sel.hot + sel.lod) {
      pase(`nodos vivos = hot+lod (${sel.hot}+${sel.lod}, cold ${sel.cold})`);
    } else {
      pana('nodos vivos = hot+lod', JSON.stringify({ nodos: presupuesto.nodos.length, sel }));
    }
    const nieblaMal = presupuesto.nodos.filter((n) => (
      (n.nivel === 'activo' && (n.niebla !== 'viva' || n.fogables === 0))
      || (n.nivel === 'hot' && n.niebla !== 'bake')
      || (n.nivel === 'lod' && n.niebla !== 'ninguna')
    ));
    if (nieblaMal.length === 0) pase('niebla viva en activo, horneada en hot y ninguna en lod');
    else pana('niebla por nivel', JSON.stringify(nieblaMal));
    const lodMal = presupuesto.nodos.filter((n) => n.nivel === 'lod' && !n.sueloPlano);
    if (lodMal.length === 0) pase('lod con suelo plano (sin geometría por celda)');
    else pana('lod con suelo plano', JSON.stringify(lodMal));

    const antes = await evaluar(cdp, sessionId, `({ f: window.game.protagonista.fila, c: window.game.protagonista.columna })`);
    let movido = false;
    let despues = antes;
    for (let intento = 0; intento < 4 && !movido; intento++) {
      await evaluar(cdp, sessionId, `(() => {
        const g = window.game; const p = g.protagonista; const m = g.mapaLaberinto;
        const c0 = m[p.fila]?.[p.columna];
        const opciones = [[-1,0,'superior'],[1,0,'inferior'],[0,-1,'izquierdo'],[0,1,'derecho']];
        for (const [df, dc, muro] of opciones) {
          const nf = p.fila + df, nc = p.columna + dc;
          const destino = m[nf]?.[nc];
          if (!c0 || !destino || !destino.esTransitable || c0.muros[muro]) continue;
          if (p.intentarMover(df, dc, g)) return true;
        }
        return false;
      })()`);
      await SLEEP(500);
      despues = await evaluar(cdp, sessionId, `({ f: window.game.protagonista.fila, c: window.game.protagonista.columna })`);
      movido = antes.f !== despues.f || antes.c !== despues.c;
    }
    if (movido) {
      pase('el jugador se mueve con el modo 3D activo');
    } else {
      // Un callejón sin salida en el spawn no distingue «no se mueve» de «no hay
      // a dónde»: si no hay vecino transitable, no se puede probar el movimiento.
      const haySalida = await evaluar(cdp, sessionId, `(() => {
        const g = window.game, p = g.protagonista;
        const cel = g.mapaLaberinto[p.fila]?.[p.columna];
        if (!cel) return false;
        return [[-1,0,'superior'],[1,0,'inferior'],[0,-1,'izquierdo'],[0,1,'derecho']].some(([df, dc, muro]) => {
          const destino = g.mapaLaberinto[p.fila + df]?.[p.columna + dc];
          return !!destino && destino.esTransitable && !cel.muros[muro];
        });
      })()`);
      if (haySalida) pana('el jugador se mueve con el modo 3D activo', JSON.stringify({ antes, despues }));
      else pase('el jugador no se puede mover: spawn sin salida transitable (no se prueba)');
    }

    if (process.argv.includes('--shot')) {
      await cdp.comando('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
      await SLEEP(900);
      if (process.argv.includes('--nofog')) {
        await evaluar(cdp, sessionId, `window.game.renderer.ajustarNiebla({ noVisto: 0, recordado: 0 })`);
        await SLEEP(500);
      }
      const yawArg = process.argv.find((a) => a.startsWith('--yaw='));
      if (yawArg) {
        await evaluar(cdp, sessionId, `window.game.renderer.yaw = ${Number(yawArg.split('=')[1]) || 0}`);
        await SLEEP(600);
      }
      const shot = await cdp.comando('Page.captureScreenshot', { format: 'png' }, sessionId);
      const destino = join(process.cwd(), 'test-results', '3d-cenital.png');
      writeFileSync(destino, Buffer.from(shot.data, 'base64'));
      console.log(`  SHOT ${destino}`);
    }

    const errores = excepciones.filter((e) => !/favicon|WebGL|GPU stall|SwiftShader/i.test(e));
    if (errores.length === 0) pase('sin errores de consola');
    else pana('sin errores de consola', errores.slice(0, 3).join(' | '));
  } catch (e) {
    pana('ejecución', e.message);
    if (consola.length) console.error('consola:\n' + consola.slice(-15).join('\n'));
  } finally {
    if (!KEEP) {
      try { chrome.kill('SIGKILL'); } catch {}
      try { process.kill(-preview.pid, 'SIGKILL'); } catch {}
      try { rmSync(perfil, { recursive: true, force: true }); } catch { /* chrome aún cerrando */ }
    }
  }

  console.log(`\n[smoke3d] ${fallos === 0 ? 'TODO VERDE' : fallos + ' FALLO(S)'}`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => { console.error('[smoke3d] error fatal:', e); process.exit(1); });
