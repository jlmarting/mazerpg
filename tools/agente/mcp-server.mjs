#!/usr/bin/env node
/**
 * Servidor MCP (stdio, JSON-RPC por líneas) del jugador agéntico de mazerpg.
 *
 * Expone el cliente REAL del juego a un agente externo (p. ej. Hermes):
 * lanzar sesión, unirse a partidas, mover/pulsar teclas, leer estado y eventos,
 * usar la casa y desconectar. Sin SDK: transporte stdio mínimo y correcto.
 *
 * Uso: node tools/agente/mcp-server.mjs
 * Config OpenCode (ejemplo en docs/agente.md):
 *   "mcp": { "mazerpg": { "type": "local", "command": ["node", "tools/agente/mcp-server.mjs"] } }
 */
import { createInterface } from 'node:readline';
import { lanzar, cerrar, iniciarSolo, configurarPersonaje, snapshot, mapa, pulsar, mover, usarCasa, salirCasa, esperar, evaluar, SLEEP } from './driver.mjs';

const VERSION = '1.0.0';
const PROTOCOLO = '2024-11-05';

const HERRAMIENTAS = [
  {
    name: 'sesion_lanzar',
    description: 'Lanza el cliente real del juego (navegador headless) en modo UN JUGADOR. Opcionalmente configura el carácter (nombre/clase/color). Requiere dist/ construido si no se pasa url.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL del juego ya servido (si se omite, arranca vite preview sobre dist/)' },
        dificultad: { type: 'string', enum: ['facil', 'medio', 'dificil', 'locura'], description: 'Dificultad de la partida (por defecto facil)' },
        nombre: { type: 'string', description: 'Nombre del personaje agéntico' },
        clase: { type: 'string', description: 'Clase del personaje (guerrero, explorador, ...)' },
        color: { type: 'string', description: 'Color base del avatar' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'sesion_unirse',
    description: 'Une la sesión a una partida existente por su id (lobby Firebase). Experimental: requiere un host vivo y Firebase configurado. Lanza el cliente si no había sesión.',
    inputSchema: {
      type: 'object',
      properties: {
        partidaId: { type: 'string', description: 'Id de la partida a la que unirse' },
        modo: { type: 'string', enum: ['firebase', 'http'], description: 'Transporte (por defecto firebase)' },
      },
      required: ['partidaId'],
      additionalProperties: false,
    },
  },
  {
    name: 'mover',
    description: 'Mueve el personaje con entrada de teclado real (keydown/keyup sintetizados). Direcciones: arriba/abajo/izquierda/derecha (o w/a/s/d, flechas, up/down/left/right). Se detiene si una celda bloquea.',
    inputSchema: {
      type: 'object',
      properties: {
        direccion: { type: 'string', description: 'arriba | abajo | izquierda | derecha (o wasd/flechas)' },
        pasos: { type: 'number', minimum: 1, maximum: 50, description: 'Pasos a intentar (por defecto 1)' },
      },
      required: ['direccion'],
      additionalProperties: false,
    },
  },
  {
    name: 'pulsar',
    description: 'Pulsa una tecla cruda (p. ej. habilidades 1-6, e para equipo). Mismo camino que un humano.',
    inputSchema: {
      type: 'object',
      properties: { tecla: { type: 'string', description: 'Valor de e.key a pulsar' } },
      required: ['tecla'],
      additionalProperties: false,
    },
  },
  {
    name: 'estado',
    description: 'Snapshot de solo lectura del estado: sesión, personaje, entorno (mapa/enemigos/botín/casa), inventario/equipo, habilidades y eventos. La sección "mapa" devuelve la rejilla completa en bitmasks para navegar (1=sup, 2=inf, 4=izq, 8=der, 16=transitable).',
    inputSchema: {
      type: 'object',
      properties: {
        seccion: { type: 'string', enum: ['sesion', 'personaje', 'entorno', 'inventario', 'habilidades', 'eventos', 'mapa'], description: 'Devuelve solo esa sección' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'eventos',
    description: 'Eventos de juego desde un seq (combate, botín recogido, botín soltado).',
    inputSchema: {
      type: 'object',
      properties: { desde: { type: 'number', minimum: 0, description: 'Devuelve solo eventos con seq > desde' } },
      additionalProperties: false,
    },
  },
  {
    name: 'usar_casa',
    description: 'Abre la casa del agente por la vía legítima del juego (travesía por el portal de housing).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'salir_casa',
    description: 'Sale de la casa del agente por el portal de vuelta (si está dentro).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'esperar',
    description: 'Espera N milisegundos (máx. 30000) para dejar avanzar la simulación.',
    inputSchema: {
      type: 'object',
      properties: { ms: { type: 'number', minimum: 0, maximum: 30000 } },
      required: ['ms'],
      additionalProperties: false,
    },
  },
  {
    name: 'desconectar',
    description: 'Cierra el navegador y la sesión del agente (desconexión limpia).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

let sesion = null;
let cola = Promise.resolve();

function log(...args) {
  process.stderr.write(`[mazerpg-agente] ${args.join(' ')}\n`);
}

async function sesionActiva() {
  if (!sesion) throw new Error('No hay sesión activa: llama a sesion_lanzar primero');
  return sesion;
}

async function asegurarCliente() {
  if (!sesion) sesion = await lanzar({});
  return sesion;
}

async function ejecutar(nombre, args = {}) {
  switch (nombre) {
    case 'sesion_lanzar': {
      if (sesion) { await cerrar(sesion); sesion = null; }
      sesion = await lanzar({ url: args.url ?? null });
      let estado = await iniciarSolo(sesion, args.dificultad ?? 'facil');
      let personaje = null;
      if (args.nombre || args.clase || args.color) {
        personaje = await configurarPersonaje(sesion, args);
        await SLEEP(200);
        estado = await snapshot(sesion);
      }
      return { ok: true, url: sesion.url, personaje, estado };
    }
    case 'sesion_unirse': {
      const h = await asegurarCliente();
      const partidaId = String(args.partidaId ?? '');
      if (!partidaId) throw new Error('partidaId requerido');
      await evaluar(h, `window.game.onJoinGame(${JSON.stringify(partidaId)}, ${JSON.stringify(args.modo ?? 'firebase')})`);
      try {
        await esperar(h, 'window.game.motorIniciado === true', 20000, 'motor iniciado tras unirse');
      } catch {
        return { ok: false, error: 'No se pudo confirmar la unión (¿host vivo / Firebase configurado?)', partidaId, estado: await snapshot(h) };
      }
      return { ok: true, partidaId, estado: await snapshot(h) };
    }
    case 'mover': {
      const h = await sesionActiva();
      const r = await mover(h, args.direccion, args.pasos ?? 1);
      return { ...r, estado: await snapshot(h) };
    }
    case 'pulsar': {
      const h = await sesionActiva();
      if (!args.tecla) throw new Error('tecla requerida');
      return { ...(await pulsar(h, String(args.tecla))), estado: await snapshot(h) };
    }
    case 'estado': {
      const h = await sesionActiva();
      if (args.seccion === 'mapa') return { ok: true, mapa: await mapa(h) };
      const s = await snapshot(h);
      return args.seccion ? { ok: true, [args.seccion]: s[args.seccion] } : { ok: true, estado: s };
    }
    case 'eventos': {
      const h = await sesionActiva();
      const s = await snapshot(h);
      const desde = Number(args.desde ?? 0);
      return { ok: true, eventos: s.eventos.filter((e) => e.seq > desde), ultimoSeq: s.eventos.length ? s.eventos[s.eventos.length - 1].seq : 0 };
    }
    case 'usar_casa': {
      const h = await sesionActiva();
      return await usarCasa(h);
    }
    case 'salir_casa': {
      const h = await sesionActiva();
      return await salirCasa(h);
    }
    case 'esperar': {
      const ms = Math.min(30000, Math.max(0, Number(args.ms ?? 0)));
      await SLEEP(ms);
      return { ok: true, ms };
    }
    case 'desconectar': {
      if (sesion) { await cerrar(sesion); sesion = null; }
      return { ok: true };
    }
    default:
      throw new Error(`Herramienta desconocida: ${nombre}`);
  }
}

function responder(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function resultado(id, result) {
  responder({ jsonrpc: '2.0', id, result });
}

function errorRpc(id, code, message, data) {
  responder({ jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } });
}

async function manejar(msg) {
  const { id, method, params } = msg;

  if (method === 'initialize') {
    resultado(id, {
      protocolVersion: PROTOCOLO,
      capabilities: { tools: {} },
      serverInfo: { name: 'mazerpg-agente', version: VERSION },
    });
    return;
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') { resultado(id, {}); return; }

  if (method === 'tools/list') {
    resultado(id, { tools: HERRAMIENTAS });
    return;
  }

  if (method === 'tools/call') {
    const nombre = params?.name;
    const args = params?.arguments ?? {};
    const herramienta = HERRAMIENTAS.find((t) => t.name === nombre);
    if (!herramienta) {
      resultado(id, { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Herramienta desconocida: ${nombre}` }) }], isError: true });
      return;
    }
    try {
      const r = await ejecutar(nombre, args);
      resultado(id, { content: [{ type: 'text', text: JSON.stringify(r) }], isError: r?.ok === false });
    } catch (e) {
      resultado(id, {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: String(e?.message ?? e), herramienta: nombre }) }],
        isError: true,
      });
    }
    return;
  }

  if (id !== undefined) errorRpc(id, -32601, `Método no soportado: ${method}`);
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (linea) => {
  const texto = linea.trim();
  if (!texto) return;
  let msg;
  try {
    msg = JSON.parse(texto);
  } catch (e) {
    errorRpc(null, -32700, `JSON inválido: ${e.message}`);
    return;
  }
  cola = cola.then(() => manejar(msg)).catch((e) => log('error:', String(e?.stack ?? e)));
});

async function apagar() {
  if (sesion) {
    const h = sesion;
    sesion = null;
    try { await cerrar(h); } catch { /* apagado best-effort */ }
  }
  process.exit(0);
}
process.on('SIGINT', apagar);
process.on('SIGTERM', apagar);
// stdin cerrado (p. ej. tubería de una sola pasada): termina de procesar la cola
// antes de apagar, para no cortar llamadas en curso.
rl.on('close', () => { cola.then(apagar, apagar); });

log(`servidor MCP iniciado (stdio, ${HERRAMIENTAS.length} herramientas)`);
