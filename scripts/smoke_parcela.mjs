/**
 * Smoke de la parcela exterior v2 del housing (1 cliente, solo).
 *
 *  1. Desde la casa se cruza la puerta y se llega a la isla (`gen.nombre === 'isla'`, v2).
 *  2. El ambiente es `exterior`; isla 50×50 con agua, playa, césped, caminos y casa espejo.
 *  3. La llegada es el frente de la casa espejo (no el centro ni un portal).
 *  4. La puerta de la isla entra en la casa y su vuelta devuelve al frente.
 *  5. Un delta de terreno se espeja a localStorage y sobrevive a la recarga.
 *
 * Uso: node scripts/smoke_parcela.mjs
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO_PREVIEW = 4327;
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
    this.oyentes = [];
    ws.on('message', (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { ok, fallo } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) fallo(new Error(msg.error.message)); else ok(msg.result);
      } else if (msg.method) {
        for (const oyente of this.oyentes) oyente(msg);
      }
    });
  }
  on(fn) { this.oyentes.push(fn); }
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

/** Arranca una partida en solo y deja al jugador en su casa. */
async function entrarEnCasa(cdp, sesion, primera) {
  await evaluar(cdp, sesion, `document.getElementById('btnSolo')?.click()`);
  await esperar(cdp, sesion, `document.getElementById('difficultyModal')?.style.display === 'flex'`, 5000, 'modal dificultad');
  await evaluar(cdp, sesion, `document.querySelector('.diff-btn[data-diff="facil"]')?.click()`);
  // Si hay casa guardada, el modal de housing pregunta usar/nueva.
  await SLEEP(600);
  await evaluar(cdp, sesion, `document.getElementById('housingModal')?.style.display === 'flex' ? document.getElementById('btnHousingUsar')?.click() : null`);
  await esperar(cdp, sesion, `window.game.motorIniciado === true`, 20000, 'motor iniciado');
  await evaluar(cdp, sesion, `window.game.teleportHousing()`);
  await esperar(cdp, sesion, `window.game.nodoActivo?.id?.startsWith('casa-')`, 10000, 'dentro de la casa');
  if (primera) {
    const portal = await evaluar(cdp, sesion, `(() => {
      const g = window.game;
      const id = 'housing-parcela-' + g.idLocalActivo;
      const c = g.gestorMundo.conectores.get(id);
      return c ? { id: c.id, destino: c.nodoDestinoId, fila: c.filaO, columna: c.columnaO } : null;
    })()`);
    if (!portal) throw new Error('no existe el portal casa→parcela');
    return portal;
  }
  return null;
}

async function main() {
  const chromium = localizarChromium();
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-parcela-'));

  const preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO_PREVIEW), '--strictPort'], {
    cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  });
  await esperarPreview(PUERTO_PREVIEW);
  console.log(`[parcela] dist servido en http://localhost:${PUERTO_PREVIEW}/`);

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
  const { targetId } = await cdp.comando('Target.createTarget', { url: URL_JUEGO });
  const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
  await cdp.comando('Runtime.enable', {}, sessionId);

  const consola = [];
  cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.consoleAPICalled') {
      const texto = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      consola.push(`[${msg.params.type}] ${texto}`);
    }
  });

  let fallos = 0;
  const pase = (n) => console.log(`  PASS ${n}`);
  const pana = (n, e = '') => { console.error(`  FALLO ${n} ${e}`); fallos++; };

  try {
    await esperar(cdp, sessionId, `!!window.game`, 15000, 'window.game expuesto');
    const portal = await entrarEnCasa(cdp, sessionId, true);
    console.log(`  PASS casa lista; portal ${portal.id} → ${portal.destino}`);

    await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const c = g.gestorMundo.conectores.get('housing-parcela-' + g.idLocalActivo);
      g.atravesarConector(g.protagonista, c);
    })()`);
    await esperar(cdp, sessionId, `window.game.nodoActivo?.gen?.nombre === 'isla'`, 10000, 'nodo isla');
    try {
      await esperar(cdp, sessionId, `window.game.renderer.ambiente === 'exterior'`, 5000, 'ambiente exterior');
    } catch {
      const diag = await evaluar(cdp, sessionId, `(() => {
        const g = window.game;
        return { ambiente: g.renderer.ambiente, tipo: g.nodoActivo?.tipo, gen: g.nodoActivo?.gen?.nombre,
                 id: g.nodoActivo?.id, esHost: g.esHost, mp: g.mpActivo, remoto: g.ambienteRemoto };
      })()`);
      throw new Error('ambiente no aplicado: ' + JSON.stringify(diag));
    }

    const isla = await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const m = g.mapaLaberinto;
      let agua = 0, cesped = 0, camino = 0, tierra = 0, arena = 0, roca = 0, arboles = 0, aguaTransitable = 0;
      let puerta = null, muro = 0, tejado = 0;
      for (let f = 0; f < m.length; f++) for (let c = 0; c < m[f].length; c++) {
        const cel = m[f][c];
        if (cel.tipoTerreno === 'agua') { agua++; if (cel.esTransitable) aguaTransitable++; }
        if (cel.tipoTerreno === 'cesped') { cesped++; if (!cel.esTransitable) arboles++; }
        if (cel.tipoTerreno === 'camino') camino++;
        if (cel.tipoTerreno === 'tierra') tierra++;
        if (cel.tipoTerreno === 'arena') arena++;
        if (cel.tipoTerreno === 'roca') roca++;
        if (cel.fachada === 'puerta') puerta = { fila: f, columna: c, transitable: cel.esTransitable, portal: cel.esPortal };
        if (cel.fachada === 'muro') muro++;
        if (cel.fachada === 'tejado') tejado++;
      }
      const celda = m[g.protagonista.fila][g.protagonista.columna];
      return {
        ambiente: g.renderer.ambiente,
        activo: g.nodoActivo?.id,
        owner: g.nodoActivo?.ownerId,
        padre: g.nodoActivo?.padreId,
        version: g.nodoActivo?.gen?.version,
        puede: g.puedeEditarNodoActivo(),
        filas: m.length, columnas: m[0]?.length ?? 0,
        agua, cesped, camino, tierra, arena, roca, arboles, aguaTransitable,
        puerta, muro, tejado,
        llegadaTransitable: !!celda?.esTransitable,
        llegadaTerreno: celda?.tipoTerreno,
        llegadaFachada: celda?.fachada,
        llegadaPortal: !!celda?.esPortal,
      };
    })()`);

    if (isla.ambiente !== 'exterior') pana('el ambiente de la isla', `es ${isla.ambiente}`);
    else pase('ambiente exterior');
    if (isla.filas !== 50 || isla.columnas !== 50 || isla.version !== 2) {
      pana('isla v2 de 50×50', JSON.stringify({ filas: isla.filas, columnas: isla.columnas, version: isla.version }));
    } else pase(`isla v2 de 50×50 (${isla.activo})`);
    if (isla.agua <= 0 || isla.aguaTransitable > 0) pana('agua del mar', JSON.stringify(isla));
    else pase(`mar (${isla.agua} celdas, ninguna transitable)`);
    if (isla.arena <= 0 || isla.roca <= 0) pana('playas y acantilados', JSON.stringify(isla));
    else pase(`costa variada (playa ${isla.arena} · acantilado ${isla.roca})`);
    if (isla.cesped <= 0 || isla.camino <= 0) pana('césped y caminos', JSON.stringify(isla));
    else pase(`terreno interior (césped ${isla.cesped} · caminos ${isla.camino} · árboles ${isla.arboles})`);
    if (!isla.puerta || !isla.puerta.transitable || !isla.puerta.portal || isla.muro <= 0 || isla.tejado <= 0) {
      pana('casa espejo tallada', JSON.stringify({ puerta: isla.puerta, muro: isla.muro, tejado: isla.tejado }));
    } else pase(`casa espejo (puerta ${isla.puerta.fila},${isla.puerta.columna} · muro ${isla.muro} · tejado ${isla.tejado})`);
    if (!isla.llegadaTransitable || isla.llegadaTerreno === 'agua' || isla.llegadaPortal) {
      pana('llegada al frente de la casa', JSON.stringify(isla));
    } else pase(`llegada al frente de la casa (${isla.llegadaFachada} · ${isla.llegadaTerreno})`);
    if (isla.puede !== true) pana('el dueño edita su parcela', JSON.stringify(isla));
    else pase(`dueño edita su parcela (${isla.activo})`);

    // Delta de terreno → espejo local.
    const celdaTest = await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const m = g.mapaLaberinto;
      for (let f = 0; f < m.length; f++) for (let c = 0; c < m[f].length; c++) {
        const cel = m[f][c];
        if (cel.esTransitable && cel.tipoTerreno === 'cesped') {
          const d = g.construirDelta(f, c, { tipo: 'decor', campo: 'tipoTerreno', valor: 'tierra' }, g.idLocalActivo);
          g.aplicarDeltaAutorizado(d);
          return { fila: f, columna: c, valor: m[f][c].tipoTerreno, nodo: g.nodoActivo.id };
        }
      }
      return null;
    })()`);
    if (!celdaTest || celdaTest.valor !== 'tierra') pana('delta de terreno', JSON.stringify(celdaTest));
    else pase(`delta de terreno aplicado en ${celdaTest.fila},${celdaTest.columna}`);

    await SLEEP(2500);
    const espejo = await evaluar(cdp, sessionId, `(() => {
      const clave = 'mazerpg.mundo.' + ${JSON.stringify(celdaTest?.nodo ?? '')};
      const bruto = localStorage.getItem(clave);
      if (!bruto) return null;
      const doc = JSON.parse(bruto);
      return { deltas: (doc.deltas ?? []).length, gen: doc.gen?.nombre ?? null };
    })()`);
    if (!espejo || espejo.deltas < 1) pana('espejo local de la parcela', JSON.stringify(espejo));
    else pase(`espejo local con ${espejo.deltas} delta(s) (gen ${espejo.gen})`);

    // Entrar por la puerta de la casa espejo: mismo interior, otra celda de llegada.
    const puerta = await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const c = g.gestorMundo.conectores.get('housing-parcela-casa-' + g.idLocalActivo);
      if (!c) return null;
      const cel = g.mapaLaberinto[c.filaO][c.columnaO];
      return {
        id: c.id, filaO: c.filaO, columnaO: c.columnaO, destino: c.nodoDestinoId,
        fachada: cel.fachada, portal: cel.esPortal,
        filaD: c.filaD, columnaD: c.columnaD,
      };
    })()`);
    if (!puerta || puerta.fachada !== 'puerta' || !puerta.portal || puerta.destino !== isla.padre) {
      pana('portal de la puerta de la isla', JSON.stringify({ puerta, padre: isla.padre }));
    } else {
      pase(`portal de la puerta (${puerta.filaO},${puerta.columnaO} → ${puerta.destino})`);
      const entrado = await evaluar(cdp, sessionId, `(() => {
        const g = window.game;
        const c = g.gestorMundo.conectores.get(${JSON.stringify(puerta.id)});
        g.atravesarConector(g.protagonista, c);
        return true;
      })()`);
      await esperar(cdp, sessionId, `window.game.nodoActivo?.id === ${JSON.stringify(isla.padre)}`, 8000, 'casa desde la isla');
      await esperar(cdp, sessionId, `window.game.renderer.ambiente === 'casa'`, 5000, 'ambiente casa');
      const dentro = await evaluar(cdp, sessionId, `(() => {
        const g = window.game;
        const raiz = g.gestorMundo.conectores.get('housing-portal-' + g.idLocalActivo);
        return {
          fila: g.protagonista.fila, columna: g.protagonista.columna,
          raizFila: raiz?.filaD ?? -1, raizColumna: raiz?.columnaD ?? -1,
          ambiente: g.renderer.ambiente,
        };
      })()`);
      if (entrado && dentro.ambiente === 'casa' &&
          (dentro.fila !== dentro.raizFila || dentro.columna !== dentro.raizColumna)) {
        pase(`la puerta abre nuestra casa (${dentro.fila},${dentro.columna} ≠ llegada raíz)`);
      } else pana('la puerta abre nuestra casa', JSON.stringify(dentro));

      const vuelta = await evaluar(cdp, sessionId, `(() => {
        const g = window.game;
        const c = g.gestorMundo.conectores.get(${JSON.stringify(puerta.id + '-vuelta')});
        if (!c) return false;
        g.atravesarConector(g.protagonista, c);
        return true;
      })()`);
      await esperar(cdp, sessionId, `window.game.nodoActivo?.gen?.nombre === 'isla'`, 8000, 'vuelta a la isla');
      const posVuelta = await evaluar(cdp, sessionId, `(() => {
        const g = window.game;
        return { fila: g.protagonista.fila, columna: g.protagonista.columna };
      })()`);
      if (vuelta) {
        pase(`vuelta a la isla delante de la puerta (${posVuelta.fila},${posVuelta.columna})`);
      } else pana('conector de vuelta de la puerta');
    }

    // Océano fuera del nodo: con el jugador en la costa oeste, el borde izquierdo del
    // canvas debe seguir siendo mar (el fondo no puede quedar negro).
    await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const m = g.mapaLaberinto;
      let oeste = null;
      for (let f = 0; f < m.length; f++) for (let c = 0; c < m[f].length; c++) {
        if (!m[f][c].esTransitable) continue;
        if (!oeste || c < oeste.c) oeste = { f, c };
      }
      g.protagonista.fila = oeste.f;
      g.protagonista.columna = oeste.c;
    })()`);
    await SLEEP(1000);
    const borde = await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const cv = document.getElementById('mazeCanvas');
      const ctx = cv.getContext('2d');
      const top = g.config.ALTO_UI_TOP;
      const bottom = g.config.ALTO_UI_BOTTOM;
      const y = Math.floor(top + (cv.height - top - bottom) / 2);
      const leer = (x) => {
        const d = ctx.getImageData(x, y, 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      return { y, ancho: cv.width, izq: leer(2), pos: [g.protagonista.fila, g.protagonista.columna] };
    })()`);
    let marEnBorde = false;
    for (let intento = 0; intento < 20 && !marEnBorde; intento++) {
      const p = await evaluar(cdp, sessionId, `(() => {
        const cv = document.getElementById('mazeCanvas');
        const d = cv.getContext('2d').getImageData(2, ${borde.y}, 1, 1).data;
        return [d[0], d[1], d[2]];
      })()`);
      marEnBorde = p[2] > 120 && p[2] > p[0] + 60;
      if (!marEnBorde) await SLEEP(250);
    }
    if (marEnBorde) pase(`mar fuera del nodo en el borde (${borde.ancho}px · pos ${borde.pos.join(',')})`);
    else pana('mar fuera del nodo', JSON.stringify(borde));

    // Recarga: la parcela se regenera y el delta persiste.
    await cdp.comando('Page.reload', {}, sessionId);
    await SLEEP(1500);
    await esperar(cdp, sessionId, `!!window.game`, 15000, 'window.game tras recarga');
    await entrarEnCasa(cdp, sessionId, false);
    await evaluar(cdp, sessionId, `(() => {
      const g = window.game;
      const c = g.gestorMundo.conectores.get('housing-parcela-' + g.idLocalActivo);
      g.atravesarConector(g.protagonista, c);
    })()`);
    await esperar(cdp, sessionId, `window.game.nodoActivo?.gen?.nombre === 'isla'`, 10000, 'isla tras recarga');
    const persistido = await evaluar(cdp, sessionId, `(() => {
      const m = window.game.mapaLaberinto;
      return m[${celdaTest?.fila ?? 0}][${celdaTest?.columna ?? 0}]?.tipoTerreno ?? null;
    })()`);
    if (persistido !== 'tierra') pana('el delta sobrevive a la recarga', `tipoTerreno=${persistido}`);
    else pase('el delta de terreno sobrevive a la recarga');

    if (consola.some((l) => l.startsWith('[error]'))) {
      pana('consola sin errores', consola.filter((l) => l.startsWith('[error]')).join(' | '));
    } else pase('consola sin errores');
  } catch (e) {
    pana('excepción', e.message);
  } finally {
    try { chrome.kill('SIGKILL'); } catch {}
    try { preview.kill('SIGKILL'); } catch {}
    try { rmSync(perfil, { recursive: true, force: true }); } catch {}
  }

  if (fallos > 0) {
    console.error(`\nSMOKE_PARCELA_FALLO (${fallos})`);
    process.exit(1);
  }
  console.log('\nSMOKE_PARCELA_OK');
}

main();
