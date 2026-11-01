/**
 * Smoke E2E del servidor MCP del jugador agéntico (stdio JSON-RPC).
 *
 * Habla con tools/agente/mcp-server.mjs como lo haría Hermes:
 *   initialize → tools/list → sesion_lanzar → estado → mover → eventos → desconectar
 *
 * Uso: node scripts/smoke_mcp_agente.mjs
 */
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ESPERADAS = ['sesion_lanzar', 'sesion_unirse', 'mover', 'pulsar', 'estado', 'eventos', 'usar_casa', 'salir_casa', 'esperar', 'desconectar'];

let fallos = 0;
const pase = (n) => console.log(`  PASS ${n}`);
const pana = (n, e = '') => { console.error(`  FALLO ${n} ${e}`); fallos++; };

const srv = spawn(process.execPath, [join(RAIZ, 'tools/agente/mcp-server.mjs')], {
  cwd: RAIZ, stdio: ['pipe', 'pipe', 'pipe'],
});
srv.stderr.on('data', (d) => process.stderr.write(d));

let buffer = '';
const pendientes = new Map();
let id = 0;
let protocoloRoto = false;

srv.stdout.on('data', (d) => {
  buffer += d.toString();
  let i;
  while ((i = buffer.indexOf('\n')) >= 0) {
    const linea = buffer.slice(0, i).trim();
    buffer = buffer.slice(i + 1);
    if (!linea) continue;
    let msg;
    try { msg = JSON.parse(linea); } catch (e) { protocoloRoto = true; console.error(`  stdout no-JSON: ${linea.slice(0, 120)}`); continue; }
    if (msg.id !== undefined && pendientes.has(msg.id)) {
      const { ok, fallo } = pendientes.get(msg.id);
      pendientes.delete(msg.id);
      if (msg.error) fallo(new Error(`${msg.error.message}`));
      else ok(msg.result);
    }
  }
});

function rpc(method, params = {}) {
  const reqId = ++id;
  return new Promise((ok, fallo) => {
    pendientes.set(reqId, { ok, fallo });
    srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: reqId, method, params }) + '\n');
    setTimeout(() => {
      if (pendientes.has(reqId)) {
        pendientes.delete(reqId);
        fallo(new Error(`timeout esperando ${method} (${reqId})`));
      }
    }, 90000);
  });
}

function notificar(method, params = {}) {
  srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
}

const contenido = (result) => JSON.parse(result.content[0].text);

async function main() {
  try {
    const init = await rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } });
    if (init?.protocolVersion && init?.capabilities?.tools) pase(`initialize (${init.serverInfo?.name} v${init.serverInfo?.version})`);
    else pana('initialize', JSON.stringify(init));
    notificar('notifications/initialized');

    const lista = await rpc('tools/list');
    const nombres = (lista?.tools ?? []).map((t) => t.name);
    const faltan = ESPERADAS.filter((n) => !nombres.includes(n));
    if (faltan.length === 0) pase(`tools/list: ${nombres.length} herramientas (${nombres.join(', ')})`);
    else pana('tools/list', `faltan ${faltan.join(', ')}`);

    const lanzar = contenido(await rpc('tools/call', { name: 'sesion_lanzar', arguments: { dificultad: 'facil', nombre: 'Hermes-MCP' } }));
    if (lanzar?.ok && lanzar.estado?.sesion?.motorIniciado) pase(`sesion_lanzar: ${lanzar.url} (nodo ${lanzar.estado.sesion.nodoActivoId})`);
    else pana('sesion_lanzar', JSON.stringify(lanzar).slice(0, 300));

    const personaje = contenido(await rpc('tools/call', { name: 'estado', arguments: { seccion: 'personaje' } }));
    if (personaje?.personaje?.nombre === 'Hermes-MCP') pase(`estado/personaje: ${personaje.personaje.nombre} (${personaje.personaje.clase})`);
    else pana('estado/personaje', JSON.stringify(personaje).slice(0, 200));

    let movimiento = null;
    for (const dir of ['arriba', 'abajo', 'izquierda', 'derecha']) {
      const r = contenido(await rpc('tools/call', { name: 'mover', arguments: { direccion: dir, pasos: 2 } }));
      if (r?.movido) { movimiento = { dir, r }; break; }
    }
    if (movimiento) pase(`mover ${movimiento.dir}: (${movimiento.r.desde.fila},${movimiento.r.desde.columna}) → (${movimiento.r.hasta.fila},${movimiento.r.hasta.columna})`);
    else pana('mover', 'ninguna dirección movió');

    const eventos = contenido(await rpc('tools/call', { name: 'eventos', arguments: { desde: 0 } }));
    if (eventos?.ok && Array.isArray(eventos.eventos)) pase(`eventos: ${eventos.eventos.length} (ultimoSeq ${eventos.ultimoSeq})`);
    else pana('eventos', JSON.stringify(eventos).slice(0, 200));

    const esperar = contenido(await rpc('tools/call', { name: 'esperar', arguments: { ms: 120 } }));
    if (esperar?.ok) pase('esperar'); else pana('esperar');

    const desconectar = contenido(await rpc('tools/call', { name: 'desconectar', arguments: {} }));
    if (desconectar?.ok) pase('desconectar'); else pana('desconectar', JSON.stringify(desconectar));

    const errorEsperado = await rpc('tools/call', { name: 'estado', arguments: {} });
    const trasCerrar = contenido(errorEsperado);
    if (trasCerrar?.ok === false) pase('estado sin sesión devuelve error controlado');
    else pana('estado sin sesión', JSON.stringify(trasCerrar).slice(0, 200));

    if (!protocoloRoto) pase('stdout solo JSON-RPC (logs en stderr)');
    else pana('stdout limpio', 'se detectó salida no-JSON');
  } catch (e) {
    pana('secuencia MCP', `— ${e.stack ?? e.message}`);
  } finally {
    try { srv.stdin.end(); } catch { /* ya cerrado */ }
    await new Promise((ok) => {
      if (srv.exitCode !== null) return ok();
      srv.once('exit', () => ok());
      setTimeout(() => { try { srv.kill(); } catch { /* muerto */ } ok(); }, 4000);
    });
  }

  console.log(fallos === 0 ? '\nMCP_AGENTE_OK' : `\nMCP_AGENTE_FAIL_${fallos}`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('[mcp-agente] ERROR FATAL:', e);
  process.exit(1);
});
