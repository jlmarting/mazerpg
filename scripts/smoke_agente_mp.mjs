/**
 * Smoke E2E del jugador agéntico en multijugador (host real + MCP).
 *
 *   H1 (host): MULTIJUGADOR → CREAR (fácil) → sala Firebase.
 *   Agente:    servidor MCP de tools/agente/mcp-server.mjs → `sesion_unirse` por id.
 *   Verifica:  sesión unida (partidaId/modo), motor iniciado, host ve al agente,
 *              movimiento del agente sincronizado en el host y desconexión limpia.
 *
 * Requiere dist/ con claves Firebase y chrome-headless-shell (Playwright).
 * Uso: node scripts/smoke_agente_mp.mjs
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { RAIZ, lanzar, cerrar, evaluar, SLEEP } from '../tools/agente/driver.mjs';

let fallos = 0;
const pase = (n) => console.log(`  PASS ${n}`);
const pana = (n, e = '') => { console.error(`  FALLO ${n} ${e}`); fallos++; };

async function esperarEval(handle, cond, ms, etiqueta) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    try { if (await evaluar(handle, cond)) return true; } catch { /* recarga */ }
    await SLEEP(300);
  }
  throw new Error(`timeout esperando ${etiqueta}`);
}

async function main() {
  let srv = null;
  let host = null;
  try {
    host = await lanzar({});
    await evaluar(host, `document.getElementById('btnModoFirebase')?.click()`);
    await evaluar(host, `document.getElementById('btnCrearPartida')?.click()`);
    await evaluar(host, `document.querySelector('.diff-btn[data-diff="facil"]')?.click()`);
    await SLEEP(1200);
    await evaluar(host, `document.getElementById('housingModal')?.style.display === 'flex' ? document.getElementById('btnHousingUsar')?.click() : null`);
    await esperarEval(host, 'window.game.motorIniciado === true', 30000, 'host motor');
    const sala = await evaluar(host, `window.game.network?.idPartidaActual ?? null`);
    if (!sala) throw new Error('host sin idPartidaActual');
    pase(`host Firebase creado (${sala})`);

    srv = spawn(process.execPath, [join(RAIZ, 'tools/agente/mcp-server.mjs')], {
      cwd: RAIZ, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buffer = '';
    const pendientes = new Map();
    let id = 0;
    srv.stdout.on('data', (d) => {
      buffer += d.toString();
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const linea = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!linea) continue;
        let msg;
        try { msg = JSON.parse(linea); } catch { continue; }
        if (msg.id !== undefined && pendientes.has(msg.id)) {
          const { ok, fallo } = pendientes.get(msg.id);
          pendientes.delete(msg.id);
          msg.error ? fallo(new Error(msg.error.message)) : ok(msg.result);
        }
      }
    });
    srv.stderr.on('data', (d) => process.stderr.write(`[mcp] ${d}`));
    const rpc = (method, params = {}) => new Promise((ok, fallo) => {
      const reqId = ++id;
      pendientes.set(reqId, { ok, fallo });
      srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: reqId, method, params }) + '\n');
      setTimeout(() => {
        if (pendientes.has(reqId)) { pendientes.delete(reqId); fallo(new Error(`timeout ${method}`)); }
      }, 90000);
    });
    const llamar = async (name, args = {}) => {
      const res = await rpc('tools/call', { name, arguments: args });
      return JSON.parse(res?.content?.[0]?.text ?? '{}');
    };

    const init = await rpc('initialize', {});
    pase(`MCP initialize (${init.serverInfo?.name})`);
    const union = await llamar('sesion_unirse', { partidaId: sala, modo: 'firebase' });
    if (!union.ok) throw new Error(`sesion_unirse falló: ${JSON.stringify(union)}`);
    pase(`sesion_unirse OK (${sala})`);

    const estado1 = await llamar('estado');
    const s1 = estado1.estado;
    if (s1.sesion.partidaId === sala) pase(`sesión del agente en la partida (${sala})`);
    else pana('sesión del agente', `partidaId=${s1.sesion.partidaId}`);
    if (s1.sesion.modo === 'firebase') pase('sesión en modo firebase');
    else pana('modo de sesión', s1.sesion.modo);
    if (s1.sesion.motorIniciado) pase('motor del agente iniciado');
    else pana('motor del agente', 'no iniciado');

    // Housing por jugador: si el agente nace en su casa, sale por el portal de vuelta.
    const enCasa = typeof s1.sesion.nodoActivoId === 'string' && s1.sesion.nodoActivoId.startsWith('casa-');
    let s2 = s1;
    if (enCasa) {
      const salida = await llamar('salir_casa');
      if (!salida.ok) pana('salir_casa', JSON.stringify(salida));
      else pase(`salir_casa OK (nodo ${salida.nodo})`);
      s2 = (await llamar('estado')).estado;
      if (s2.sesion.nodoActivoId === s1.sesion.nodoActivoId) {
        pana('salir_casa', 'el agente sigue en su casa');
      } else {
        pase(`agente fuera de su casa (${s2.sesion.nodoActivoId})`);
      }
    } else {
      pase('agente en el mundo del host (sin casa propia que abandonar)');
    }

    await esperarEval(host, `[...window.game.remotosActivos.values()].some((r) => r?.entidad)`, 30000, 'host ve entidad remota');
    const remoto = await evaluar(host, `(() => { const r=[...window.game.remotosActivos.values()].find(x=>x?.entidad); return r ? { nombre: r.entidad.nombre, fila: r.entidad.fila, columna: r.entidad.columna } : null; })()`);
    pase(`host ve al agente (${JSON.stringify(remoto)})`);

    const posAntes = { fila: s2.personaje.fila, columna: s2.personaje.columna };
    let mov = null;
    for (const direccion of ['derecha', 'abajo', 'izquierda', 'arriba']) {
      mov = await llamar('mover', { direccion, pasos: 2 });
      const p = mov?.estado?.personaje;
      if (p && (p.fila !== posAntes.fila || p.columna !== posAntes.columna)) break;
    }
    await SLEEP(1500);
    const estado2 = await llamar('estado');
    const posAgente = { fila: estado2.estado.personaje.fila, columna: estado2.estado.personaje.columna };
    try {
      await esperarEval(host, `[...window.game.remotosActivos.values()].some((r) => r?.entidad)`, 15000, 'host ve entidad tras mover');
    } catch { /* se reporta abajo con el valor actual */ }
    const posHost = await evaluar(host, `(() => { const r=[...window.game.remotosActivos.values()].find(x=>x?.entidad); return r ? r.entidad.fila + ':' + r.entidad.columna : 'sin'; })()`);
    pase(`movimiento del agente ${posAntes.fila}:${posAntes.columna} → ${posAgente.fila}:${posAgente.columna} (${mov?.ok ? 'ok' : 'sin paso'})`);
    if (posHost === `${posAgente.fila}:${posAgente.columna}`) pase(`posición sincronizada en el host (${posHost})`);
    else pana('posición sincronizada en el host', `host=${posHost} agente=${posAgente.fila}:${posAgente.columna}`);

    await llamar('desconectar');
    pase('desconectar');
  } catch (e) {
    pana('secuencia E2E agente MP', e.message);
  } finally {
    try { if (srv) srv.kill(); } catch { /* noop */ }
    try { if (host) await cerrar(host); } catch { /* noop */ }
  }
  console.log(fallos === 0 ? '\nAGENTE_MP_OK' : `\nAGENTE_MP_FAIL_${fallos}`);
  process.exit(fallos === 0 ? 0 : 1);
}

main();
