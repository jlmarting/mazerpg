/**
 * Smoke de REANUDACIÓN DE CANAL (propuesta g) en los 3 modos de multijugador.
 *
 * Escenarios por modo (HTTP, Firebase, manual):
 *   Z1 — canal zombi: el DataChannel sigue abierto pero el invitado deja de
 *        recibir snapshots. El watcher debe avisar, mostrar REANUDAR CANAL y
 *        el clic debe reanudar ICE sin tocar la partida.
 *   Z2 — transporte muerto: se cierra el pc del invitado. `reanudarCanal()`
 *        debe agotar los 3 intentos de `restartIce()` y caer al fallback de su
 *        modo (re-negociación HTTP/Firebase; NUEVA OFERTA en manual), con el
 *        canal nuevo abierto y snapshots frescos (mundo intacto).
 *
 * Uso:
 *   pnpm build && node scripts/smoke_reconexion.mjs
 *   SMOKE_MODO=http node scripts/smoke_reconexion.mjs
 *   SMOKE_MODO=http,firebase,manual SMOKE_PORT=4355 node scripts/smoke_reconexion.mjs
 *
 * Firebase necesita dist/index.html con claves reales (CI o
 * scripts/inyectar-config-local.mjs).
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUERTO_PREVIEW = Number(process.env.SMOKE_PORT) || 4355;
// 8080 suele estar ocupado por servicios del escritorio (SearXNG): signaling propio.
const PUERTO_SIGNALING = Number(process.env.SMOKE_SIGNALING_PORT) || 8099;
const SIGNALING_URL = `http://localhost:${PUERTO_SIGNALING}`;
const MODOS = (process.env.SMOKE_MODO || 'http,firebase,manual').split(',').map((m) => m.trim()).filter(Boolean);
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

function esperarPuerto(puerto, etiqueta, intentos = 80) {
  return new Promise((ok, fallo) => {
    const t = setInterval(() => {
      fetch(`http://localhost:${puerto}/`).then((r) => {
        if (r.status < 500) { clearInterval(t); ok(); }
      }).catch(() => {});
      if (intentos-- <= 0) { clearInterval(t); fallo(new Error(`${etiqueta} no responde en :${puerto}`)); }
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

let cdp = null;
let fallos = 0;
let pases = 0;
const pase = (texto) => { pases++; console.log(`  PASS ${texto}`); };
const pana = (texto, extra = '') => { fallos++; console.error(`  FALLO ${texto} ${extra}`); };

async function evaluar(sesion, expr) {
  const r = await cdp.comando('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sesion);
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
  return r.result?.value;
}

async function esperar(sesion, cond, ms, etiqueta) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await evaluar(sesion, cond)) return;
    await SLEEP(300);
  }
  throw new Error(`timeout: ${etiqueta}`);
}

/** Canal del modo actual (HTTP vive en networkHttp; Firebase/manual en network). */
const RED = `(window.game.modoMultijugador === 'http' ? window.game.networkHttp : window.game.network)`;
/** Primer peer remoto del canal (el id de la clave cambia con el handshake). */
const CANAL = `(() => { const red = ${RED}; if (!red?.jugadoresRemotos) return null; const it = red.jugadoresRemotos.values().next(); return it.done ? null : it.value; })()`;

/** Estado observable del cliente, incluido el canal y el contador de snapshots. */
const ESTADO = `(() => {
  const g = window.game;
  const red = ${RED};
  const remotos = [];
  red?.jugadoresRemotos?.forEach?.((j, id) => remotos.push({
    id: String(id),
    pc: j?.pc?.connectionState ?? null,
    ice: j?.pc?.iceConnectionState ?? null,
    dc: j?.dc?.readyState ?? null,
  }));
  const boton = document.getElementById('btnReanudarCanal');
  return JSON.stringify({
    modo: g.modoMultijugador,
    motor: g.motorIniciado === true,
    host: g.esHost === true,
    sala: red?.idPartidaActual ?? null,
    mapa: g.mapaLaberinto?.length ?? 0,
    remotos: g.remotosActivos?.size ?? 0,
    snapshots: g.__snapshots ?? 0,
    silencio: g._ultimoSnapshotMs ? Date.now() - g._ultimoSnapshotMs : -1,
    boton: boton ? boton.style.display : 'n/a',
    canal: remotos,
  });
})()`;

/** Sonda: log accesible, contador de snapshots y capacidad de enmudecer snapshots. */
const INSTALAR_SONDA = `(() => {
  const g = window.game;
  if (g.__sonda) return true;
  g.__sonda = true;
  g.__logs = [];
  g.__snapshots = 0;
  const origLog = g.registrarEventoLog ? g.registrarEventoLog.bind(g) : null;
  g.registrarEventoLog = (m) => { try { g.__logs.push(String(m)); } catch {} return origLog ? origLog(m) : undefined; };
  g.__origProcesar = g.procesarMensajeMultiplayer.bind(g);
  g.procesarMensajeMultiplayer = (msg, id) => {
    if (msg?.tipo === 'snapshot') {
      g.__snapshots++;
      if (g.__mudoSnapshot) return undefined;
    }
    return g.__origProcesar(msg, id);
  };
  return true;
})()`;

async function estado(sesion) {
  return JSON.parse(await evaluar(sesion, ESTADO));
}

async function logsDe(sesion) {
  return JSON.parse(await evaluar(sesion, `JSON.stringify(window.game.__logs || [])`));
}

const CONSOLA = new Map(); // sessionId -> { nombre, lineas }
async function volcarConsola(sesion, etiqueta) {
  const reg = CONSOLA.get(sesion);
  if (!reg) return;
  const errores = reg.lineas.filter((l) => l.startsWith('ERROR') || l.startsWith('EXC')).slice(-10);
  if (errores.length) console.error(`  [consola ${etiqueta}] ${errores.join(' | ')}`);
}

async function volcarLogs(sesion, etiqueta) {
  const logs = await logsDe(sesion).catch(() => []);
  console.error(`  [diag ${etiqueta}] ${logs.slice(-14).join(' | ')}`);
  console.error(`  [diag ${etiqueta}] estado ${JSON.stringify(await estado(sesion).catch(() => null))}`);
}

async function esperarLog(sesion, patron, ms, etiqueta) {
  const fuente = JSON.stringify(patron.source);
  const flags = JSON.stringify(patron.flags);
  await esperar(sesion, `(window.game.__logs || []).some((m) => new RegExp(${fuente}, ${flags}).test(m))`, ms, etiqueta);
}

async function abrirPagina(nombre) {
  const { targetId } = await cdp.comando('Target.createTarget', { url: URL_JUEGO });
  const { sessionId } = await cdp.comando('Target.attachToTarget', { targetId, flatten: true });
  await cdp.comando('Runtime.enable', {}, sessionId);
  CONSOLA.set(sessionId, { nombre, lineas: [] });
  await esperar(sessionId, '!!window.game', 20000, `${nombre}: window.game`);
  await evaluar(sessionId, `window.SIGNALING_SERVER_URL = ${JSON.stringify(SIGNALING_URL)}; true`);
  await evaluar(sessionId, INSTALAR_SONDA);
  return { targetId, sessionId };
}

async function cerrarPagina(pagina) {
  try { await cdp.comando('Target.closeTarget', { targetId: pagina.targetId }); } catch { /* noop */ }
}

// ---------------------------------------------------------------- montajes

async function montarHttp() {
  const host = await abrirPagina('host-http');
  await evaluar(host.sessionId, `document.getElementById('btnModoHttp')?.click()`);
  await SLEEP(600);
  await evaluar(host.sessionId, `document.getElementById('btnCrearPartida')?.click()`);
  await SLEEP(400);
  await evaluar(host.sessionId, `document.querySelector('.diff-btn[data-diff="facil"]')?.click()`);
  await SLEEP(1200);
  await evaluar(host.sessionId, `document.getElementById('housingModal')?.style.display === 'flex' ? document.getElementById('btnHousingUsar')?.click() : null`);
  await esperar(host.sessionId, 'window.game.motorIniciado === true', 30000, 'host HTTP: motor');
  const sala = await evaluar(host.sessionId, `window.game.networkHttp?.idPartidaActual ?? null`);
  if (!sala) throw new Error('host HTTP sin sala');

  const guest = await abrirPagina('guest-http');
  await evaluar(guest.sessionId, `document.getElementById('btnModoHttp')?.click()`);
  await evaluar(guest.sessionId, `window.game.onJoinGame(${JSON.stringify(sala)}, 'http')`);
  await esperar(guest.sessionId, 'window.game.motorIniciado === true', 40000, 'invitado HTTP: motor');
  await esperar(host.sessionId, 'window.game.remotosActivos.size >= 1', 25000, 'host HTTP ve al invitado');
  await esperar(guest.sessionId, `(() => { const j = ${CANAL}; return !!(j?.dc && j.dc.readyState === 'open'); })()`, 25000, 'canal HTTP abierto');
  return { host: host.sessionId, guest: guest.sessionId, paginas: [host, guest], sala };
}

async function montarFirebase() {
  const host = await abrirPagina('host-firebase');
  const fbOk = await evaluar(host.sessionId, 'window.game.isFirebaseConfigured?.() === true');
  if (!fbOk) throw new Error('Firebase sin configurar en dist/index.html (faltan claves)');
  await evaluar(host.sessionId, `document.getElementById('btnModoFirebase')?.click()`);
  await evaluar(host.sessionId, `document.getElementById('btnCrearPartida')?.click()`);
  await SLEEP(400);
  await evaluar(host.sessionId, `document.querySelector('.diff-btn[data-diff="facil"]')?.click()`);
  await SLEEP(1500);
  await evaluar(host.sessionId, `document.getElementById('housingModal')?.style.display === 'flex' ? document.getElementById('btnHousingUsar')?.click() : null`);
  await esperar(host.sessionId, 'window.game.motorIniciado === true', 40000, 'host Firebase: motor');
  // El invitado no debe entrar hasta que el host esté publicado en la sala: si
  // lee un estado sin host, reclama el rol y la sala entra en disputa.
  await esperar(host.sessionId, `(async () => {
    const e = await window.game.coordinador?.leerEstado();
    return !!e && !e.desdeCache && e.hostId === window.game.connId;
  })()`, 25000, 'host publicado en la sala');
  const sala = await evaluar(host.sessionId, `window.game.network?.idPartidaActual ?? null`);
  if (!sala) throw new Error('host Firebase sin sala');

  const guest = await abrirPagina('guest-firebase');
  await evaluar(guest.sessionId, `document.getElementById('btnModoFirebase')?.click()`);
  await evaluar(guest.sessionId, `window.game.onJoinGame(${JSON.stringify(sala)}, 'firebase')`);
  await esperar(guest.sessionId, 'window.game.motorIniciado === true', 50000, 'invitado Firebase: motor');
  await esperar(host.sessionId, 'window.game.remotosActivos.size >= 1', 30000, 'host Firebase ve al invitado');
  await esperar(guest.sessionId, `(() => { const j = ${CANAL}; return !!(j?.dc && j.dc.readyState === 'open'); })()`, 30000, 'canal Firebase abierto');
  if (await evaluar(guest.sessionId, 'window.game.esHost === true')) throw new Error('el invitado Firebase reclamó el host');
  return { host: host.sessionId, guest: guest.sessionId, paginas: [host, guest], sala };
}

async function montarManual() {
  const host = await abrirPagina('host-manual');
  await evaluar(host.sessionId, `document.getElementById('btnCoopHost')?.click()`);
  await SLEEP(400);
  await evaluar(host.sessionId, `document.querySelector('.diff-btn[data-diff="facil"]')?.click()`);
  await esperar(host.sessionId, `(document.getElementById('manualOfferOut')?.value || '').length > 100`, 25000, 'oferta manual del host');
  const oferta = await evaluar(host.sessionId, `document.getElementById('manualOfferOut').value`);

  const guest = await abrirPagina('guest-manual');
  await evaluar(guest.sessionId, `document.getElementById('btnModoCoop')?.click()`);
  await evaluar(guest.sessionId, `document.getElementById('btnCoopGuest')?.click()`);
  await SLEEP(300);
  await evaluar(guest.sessionId, `(() => { const t = document.getElementById('manualOfferIn'); t.value = ${JSON.stringify(oferta)}; return t.value.length; })()`);
  await evaluar(guest.sessionId, `document.getElementById('btnProcesarOferta')?.click()`);
  await esperar(guest.sessionId, `(document.getElementById('manualAnswerOut')?.value || '').length > 100`, 25000, 'respuesta manual del invitado');
  const respuesta = await evaluar(guest.sessionId, `document.getElementById('manualAnswerOut').value`);
  await evaluar(host.sessionId, `(() => { const t = document.getElementById('manualAnswerIn'); t.value = ${JSON.stringify(respuesta)}; return t.value.length; })()`);
  await evaluar(host.sessionId, `document.getElementById('btnProcesarResp')?.click()`);
  await esperar(host.sessionId, 'window.game.remotosActivos.size >= 1', 25000, 'host manual ve al invitado');
  await esperar(guest.sessionId, 'window.game.motorIniciado === true', 40000, 'invitado manual: motor');
  await evaluar(host.sessionId, `document.getElementById('btnJugarManual')?.click()`);
  await esperar(guest.sessionId, `(() => { const j = ${CANAL}; return !!(j?.dc && j.dc.readyState === 'open'); })()`, 25000, 'canal manual abierto');
  return { host: host.sessionId, guest: guest.sessionId, paginas: [host, guest], sala: null };
}

// -------------------------------------------------------------- escenarios

/** Recuperación común: canal abierto, snapshots frescos, host ve al invitado, mundo intacto. */
async function esperarRecuperacion(ctx, modo, antes, etiqueta) {
  const { host, guest } = ctx;
  await esperar(guest, `(() => { const j = ${CANAL}; return !!(j?.dc && j.dc.readyState === 'open'); })()`, 70000, `${etiqueta}: canal abierto`);
  await esperar(guest, `(window.game.__snapshots || 0) > ${antes.snapshots + 1}`, 30000, `${etiqueta}: snapshots frescos`);
  await esperar(host, 'window.game.remotosActivos.size >= 1', 30000, `${etiqueta}: host ve al invitado`);
  const fin = await estado(guest);
  if (fin.mapa !== 80) throw new Error(`el invitado perdió el mundo (mapa=${fin.mapa})`);
  await esperar(guest, `document.getElementById('btnReanudarCanal')?.style.display === 'none'`, 15000, `${etiqueta}: botón oculto`);
  // El candado se libera con retraso: el escenario siguiente debe empezar limpio.
  await esperar(guest, `window.game.reconectando === false && (${RED}?.reconectando !== true)`, 12000, `${etiqueta}: candado liberado`);
  const logs = await logsDe(guest);
  const fallida = logs.find((m) => /Reconexión fallida/.test(m));
  if (fallida) throw new Error(`log de reconexión fallida: ${fallida}`);
  pase(`${modo} ${etiqueta}: canal nuevo, snapshots frescos y mundo 80×80 intacto`);
  if (modo === 'manual') {
    const lobby = await evaluar(guest, `document.getElementById('lobby')?.style.display`);
    if (lobby === 'flex') throw new Error('el invitado manual siguió en el panel tras reconectar');
    pase(`${modo} ${etiqueta}: el invitado vuelve solo a la partida`);
  }
}

/** Fallback manual: el host pide oferta nueva y el invitado la pega (dos humanos). */
async function reconectarManual(host, guest, etiqueta) {
  await evaluar(host, `document.getElementById('btnInvitarCoop')?.click()`);
  await SLEEP(400);
  const ofertaVieja = await evaluar(host, `document.getElementById('manualOfferOut')?.value || ''`);
  await evaluar(host, `document.getElementById('btnNuevaOferta')?.click()`);
  await esperar(host, `(document.getElementById('manualOfferOut')?.value || '').length > 100 && document.getElementById('manualOfferOut').value !== ${JSON.stringify(ofertaVieja)}`, 25000, 'NUEVA OFERTA del host');
  const oferta = await evaluar(host, `document.getElementById('manualOfferOut').value`);

  await esperar(guest, `document.getElementById('lobbyManual')?.style.display === 'flex'`, 25000, 'panel manual del invitado abierto');
  // La respuesta anterior sigue en el textarea: vaciarla o se leería la vieja.
  await evaluar(guest, `document.getElementById('manualAnswerOut').value = ''; true`);
  await evaluar(guest, `(() => { const t = document.getElementById('manualOfferIn'); t.value = ${JSON.stringify(oferta)}; return t.value.length; })()`);
  await evaluar(guest, `document.getElementById('btnProcesarOferta')?.click()`);
  await esperar(guest, `(document.getElementById('manualAnswerOut')?.value || '').length > 100`, 25000, 'respuesta manual');
  const respuesta = await evaluar(guest, `document.getElementById('manualAnswerOut').value`);
  await evaluar(host, `(() => { const t = document.getElementById('manualAnswerIn'); t.value = ${JSON.stringify(respuesta)}; return t.value.length; })()`);
  await evaluar(host, `document.getElementById('btnProcesarResp')?.click()`);
  pase(`manual ${etiqueta}: oferta/respuesta manual intercambiadas`);
}

/** Z1: DataChannel vivo pero datos mudos → aviso, botón y re-negociación. */
async function escenarioZombi(ctx, modo) {
  const { host, guest } = ctx;
  try {
    const antes = await estado(guest);
    await evaluar(guest, `window.game.__mudoSnapshot = true`);
    await esperar(guest, `document.getElementById('btnReanudarCanal')?.style.display === 'block'`, 30000, 'botón REANUDAR visible');
    pase(`${modo} Z1: silencio detectado y botón REANUDAR visible`);
    await esperarLog(guest, /canal silencioso/, 6000, 'aviso de canal silencioso');
    const trasAviso = await estado(guest);
    if (trasAviso.boton !== 'block') throw new Error(`el botón no aguantó visible: ${JSON.stringify(trasAviso)}`);
    pase(`${modo} Z1: el aviso queda en el log y el botón no se auto-oculta`);

    await evaluar(guest, `document.getElementById('btnReanudarCanal').click()`);
    // Con ICE sano no se fuerza restartIce: no hay ruta para señalizarlo.
    await esperarLog(guest, /transporte ICE sigue sano|re-negociando el canal/, 12000, 're-negociación disparada');
    pase(`${modo} Z1: el clic re-negocia el canal sin tocar un transporte sano`);
    await evaluar(guest, `window.game.__mudoSnapshot = false`);
    if (modo === 'manual') await reconectarManual(host, guest, 'Z1');
    await esperarRecuperacion(ctx, modo, antes, 'Z1');
  } catch (e) {
    await volcarConsola(guest, 'guest'); await volcarConsola(host, 'host');
    await volcarLogs(guest, 'guest'); await volcarLogs(host, 'host');
    if (modo === 'http') {
      console.error('  [sala host]', await evaluar(host, `(async () => {
        const url = window.SIGNALING_SERVER_URL;
        const id = window.game.networkHttp?.idPartidaActual;
        const lista = await fetch(url + '/partidas').then((r) => r.json()).catch(() => null);
        const g = await fetch(url + '/partidas/' + id + '/guests').then((r) => r.json()).catch(() => null);
        return JSON.stringify({ url, id, rooms: (lista?.partidas || []).map((p) => p.id), guests: g?.guests });
      })()`));
      console.error('  [sala guest]', await evaluar(guest, `(async () => {
        const url = window.SIGNALING_SERVER_URL;
        const id = window.game.networkHttp?.idPartidaActual;
        const r = await fetch(url + '/partidas/' + id + '/guests').then((x) => x.json()).catch(() => null);
        const buzon = await fetch(url + '/signal/' + id + '/' + window.game.connId).then((x) => x.json()).catch(() => null);
        const sig = window.game.networkHttp?.signaling;
        return JSON.stringify({ url, id, guests: r?.guests, buzon, sig: sig ? {
          init: sig.initialized, cbs: sig.onSignalCallbacks?.length, partida: sig.idPartidaActual,
          poll: !!sig.pollTimer, idLocal: window.game.networkHttp.idLocal, connId: window.game.connId,
        } : null });
      })()`));
    }
    throw e;
  } finally {
    await evaluar(guest, `window.game.__mudoSnapshot = false`).catch(() => {});
  }
}

/** Z2: transporte muerto → fallback del modo con canal nuevo y datos frescos. */
async function escenarioTransporte(ctx, modo) {
  const { host, guest } = ctx;
  try {
    const antes = await estado(guest);
    // Cerrar el transporte y pedir la reanudación en la MISMA tarea: así el
    // candado entra antes de que el cierre dispare la elección automática.
    const cerrado = await evaluar(guest, `(() => {
      const j = ${CANAL};
      if (!j?.pc) return false;
      try { j.pc.close(); } catch { return false; }
      window.__reanudar = window.game.reanudarCanal();
      return true;
    })()`);
    if (!cerrado) throw new Error('no se pudo cerrar el pc del invitado');
    await esperarLog(guest, /ICE roto y sin ruta|re-negociando el canal|intento 1\/3|Canal perdido en modo manual/, 25000, 'fallback del modo');
    pase(`${modo} Z2: el canal muerto dispara el fallback del modo`);
    if (modo === 'manual') {
      await esperarLog(guest, /Canal perdido|canal perdido/, 8000, 'instrucción manual');
      await reconectarManual(host, guest, 'Z2');
    }
    await esperarRecuperacion(ctx, modo, antes, 'Z2');
  } catch (e) {
    await volcarConsola(guest, 'guest'); await volcarConsola(host, 'host');
    await volcarLogs(guest, 'guest'); await volcarLogs(host, 'host');
    throw e;
  }
}

// ------------------------------------------------------------------- main

async function probarModo(modo) {
  console.log(`\n[reconexión] modo ${modo}`);
  const montar = modo === 'http' ? montarHttp : modo === 'firebase' ? montarFirebase : montarManual;
  const ctx = await montar();
  try {
    const st = await estado(ctx.guest);
    if (!st.motor || st.mapa !== 80) throw new Error(`invitado no está dentro: ${JSON.stringify(st)}`);
    if (st.remotos < 1) throw new Error('el host no ve al invitado antes de la prueba');
    pase(`${modo}: partida montada (canal abierto, mundo 80×80)`);
    await escenarioZombi(ctx, modo);
    await escenarioTransporte(ctx, modo);
  } finally {
    for (const p of ctx.paginas) await cerrarPagina(p);
  }
}

/** Navegador propio por modo: localStorage/sesión de un modo no contaminan el siguiente. */
async function abrirNavegador(chromium) {
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-smoke-reconexion-'));
  const chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    // Varias pestañas a la vez: sin esto Chrome estrangula los timers del host
    // en segundo plano (heartbeat/admisión) y la sala expira a los 60 s.
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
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
  const cliente = new Cdp(await conectarWs(wsUrl));
  return { chrome, perfil, cdp: cliente };
}

async function main() {
  const chromium = localizarChromium();
  let signaling = null;
  let signalingPropio = false;
  let preview = null;
  let navegador = null;

  try {
    if (MODOS.includes('http')) {
      let vivo = false;
      try { vivo = (await fetch(`${SIGNALING_URL}/`)).status < 500; } catch { /* noop */ }
      if (!vivo) {
        signaling = spawn('node', ['server/signaling.mjs'], {
          cwd: RAIZ, stdio: 'ignore', detached: true,
          env: { ...process.env, PORT: String(PUERTO_SIGNALING) },
        });
        signalingPropio = true;
      }
    }
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PUERTO_PREVIEW), '--strictPort'], {
      cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'], detached: true,
    });
    if (MODOS.includes('http')) await esperarPuerto(PUERTO_SIGNALING, 'signaling');
    await esperarPuerto(PUERTO_PREVIEW, 'preview');

    for (const modo of MODOS) {
      navegador = await abrirNavegador(chromium);
      cdp = navegador.cdp;
      cdp.on((msg) => {
        const reg = msg.sessionId ? CONSOLA.get(msg.sessionId) : null;
        if (!reg) return;
        if (msg.method === 'Runtime.exceptionThrown') {
          const d = msg.params.exceptionDetails;
          reg.lineas.push(`EXC ${d.text} ${d.exception?.description?.split('\n')[0] || ''}`);
        } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
          const texto = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0];
          reg.lineas.push(`${msg.params.type === 'error' ? 'ERROR' : 'WARN'} ${texto}`);
        }
      });
      try {
        await probarModo(modo);
      } catch (e) {
        pana(`modo ${modo}`, `— ${e.message}`);
      } finally {
        try { navegador.chrome.kill('SIGKILL'); } catch { /* noop */ }
        try { rmSync(navegador.perfil, { recursive: true, force: true }); } catch { /* noop */ }
        navegador = null;
        cdp = null;
        CONSOLA.clear();
      }
    }
  } finally {
    try { if (navegador?.chrome) navegador.chrome.kill('SIGKILL'); } catch { /* noop */ }
    try { if (preview) process.kill(-preview.pid, 'SIGKILL'); } catch { /* noop */ }
    try { if (signalingPropio && signaling) process.kill(-signaling.pid, 'SIGKILL'); } catch { /* noop */ }
  }

  console.log(`\n${pases} PASS · ${fallos} FALLO`);
  console.log(fallos === 0 ? 'SMOKE_RECONEXION_OK' : 'SMOKE_RECONEXION_FAIL');
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('SMOKE_RECONEXION_ERROR:', e.message);
  process.exit(1);
});
