/**
 * Smoke del jugador agéntico sobre el cliente REAL (dist/ + chrome-headless-shell).
 *
 * Cubre la spec del piloto (shared/spec-jugador-agentico.md §5):
 *   1. arranque solo + snapshot v1 completo
 *   2. movimiento por teclado sintetizado
 *   3. combate real (tecla hacia un enemigo real) → evento `combate`
 *   4. botín pisado → evento `botin` + inventario actualizado
 *   5. casa: usar_casa por la vía legítima (portal) y persistencia tras relanzar
 *
 * Uso: node scripts/smoke_agente.mjs
 */
import { lanzar, cerrar, iniciarSolo, configurarPersonaje, snapshot, pulsar, mover, usarCasa, evaluar, SLEEP } from '../tools/agente/driver.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let fallos = 0;
const pase = (n) => console.log(`  PASS ${n}`);
const pana = (n, e = '') => { console.error(`  FALLO ${n} ${e}`); fallos++; };

const SETUP_COMBATE = `(() => {
  const g = window.game, p = g.protagonista;
  const dirs = [[-1,0,'ArrowUp','arriba'],[1,0,'ArrowDown','abajo'],[0,-1,'ArrowLeft','izquierda'],[0,1,'ArrowRight','derecha']];
  for (const enemigo of g.listaDeEnemigos.filter(e => e.estaVivo)) {
    for (const [df, dc, key, dir] of dirs) {
      const f = enemigo.fila - df, c = enemigo.columna - dc;
      const cel = g.mapaLaberinto[f]?.[c];
      if (!cel || !cel.esTransitable) continue;
      if (g.listaDeEnemigos.some(e => e.estaVivo && e.fila === f && e.columna === c)) continue;
      p.fila = f; p.columna = c; p.ultimaInteraccion = 0;
      return { ok: true, key, dir, enemigoId: enemigo.id, enemigo: enemigo.nombre, f: enemigo.fila, c: enemigo.columna, vida: enemigo.vidaActual };
    }
  }
  return { ok: false };
})()`;

const SETUP_BOTIN = `(() => {
  const g = window.game, p = g.protagonista;
  // Limpieza del escenario de combate: sin enCombateCon el movimiento no se rehúye.
  p.enCombateCon = null;
  g.listaDeEnemigos.forEach(e => { e.enCombateCon = null; });
  const cel = g.mapaLaberinto[p.fila]?.[p.columna];
  if (!cel) return { ok: false };
  const dirs = [
    [-1,0,'ArrowUp','arriba', cel.muros.superior],
    [1,0,'ArrowDown','abajo', cel.muros.inferior],
    [0,-1,'ArrowLeft','izquierda', cel.muros.izquierdo],
    [0,1,'ArrowRight','derecha', cel.muros.derecho],
  ];
  const enemigoCerca = (f, c) => g.listaDeEnemigos.some(e => e.estaVivo && Math.abs(e.fila - f) + Math.abs(e.columna - c) <= 1);
  for (const [df, dc, key, dir, muro] of dirs) {
    if (muro) continue;
    const f = p.fila + df, c = p.columna + dc;
    const destino = g.mapaLaberinto[f]?.[c];
    if (!destino?.esTransitable) continue;
    if (enemigoCerca(f, c)) continue;
    g.dropsSuelo.push({ f, c, id: 'pocion_vida', cantidad: 2 });
    return { ok: true, key, dir, f, c };
  }
  return { ok: false };
})()`;

async function main() {
  const perfil = mkdtempSync(join(tmpdir(), 'mazerpg-agente-smoke-'));
  let h = null;

  try {
    h = await lanzar({ perfil, mantenerPerfil: true });
    let s = await iniciarSolo(h, 'facil');

    // 1. Snapshot v1
    if (s.version === 1) pase('snapshot v1'); else pana('snapshot v1', `version=${s.version}`);
    if (s.sesion.motorIniciado && s.sesion.nodoActivoId) pase(`sesión viva (nodo ${s.sesion.nodoActivoId})`);
    else pana('sesión viva', JSON.stringify(s.sesion));
    if (s.personaje && typeof s.personaje.fila === 'number') pase(`personaje en (${s.personaje.fila},${s.personaje.columna})`);
    else pana('personaje en snapshot');
    if (Array.isArray(s.habilidades) && s.habilidades.length === 7) pase('7 habilidades expuestas');
    else pana('habilidades', JSON.stringify(s.habilidades));
    if (s.entorno?.mapa?.filas > 0) pase(`mapa ${s.entorno.mapa.filas}×${s.entorno.mapa.columnas}`);
    else pana('mapa en snapshot');

    // Carácter configurable (mismos campos que la creación de personaje)
    await configurarPersonaje(h, { nombre: 'Hermes', clase: 'guerrero', color: '#cc3333' });
    await SLEEP(300);
    s = await snapshot(h);
    if (s.personaje.nombre === 'Hermes' && s.personaje.personajeCreado) pase('carácter configurado (Hermes)');
    else pana('carácter configurado', JSON.stringify(s.personaje));

    // 2. Movimiento por teclado
    let direccionMov = null;
    for (const dir of ['arriba', 'abajo', 'izquierda', 'derecha']) {
      const r = await mover(h, dir, 1);
      if (r.movido) { direccionMov = dir; pase(`movimiento ${dir}: (${r.desde.fila},${r.desde.columna}) → (${r.hasta.fila},${r.hasta.columna})`); break; }
    }
    if (!direccionMov) pana('movimiento por teclado', 'ninguna dirección movió');

    // 3. Combate real contra un enemigo real (escenario forzado: vecindad)
    const setup = await evaluar(h, SETUP_COMBATE);
    if (!setup?.ok) {
      pana('escenario de combate', 'sin enemigo con celda vecina libre');
    } else {
      console.log(`  [setup] ${setup.enemigo} (${setup.f},${setup.c}) en ${setup.dir}, hp=${setup.vida}`);
      const seqAntes = (await snapshot(h)).eventos.length ? (await snapshot(h)).eventos.at(-1).seq : 0;
      for (let i = 0; i < 14; i++) {
        await pulsar(h, setup.key);
        await SLEEP(420);
        const ev = (await snapshot(h)).eventos.filter((e) => e.tipo === 'combate' && e.seq > seqAntes);
        if (ev.length > 0) break;
      }
      s = await snapshot(h);
      const combates = s.eventos.filter((e) => e.tipo === 'combate' && e.seq > seqAntes);
      if (combates.length > 0) {
        const ultimo = combates[combates.length - 1];
        pase(`combate real: ${ultimo.datos.atacante} → ${ultimo.datos.objetivo} (-${ultimo.datos.dano} HP, vida ${ultimo.datos.vidaObjetivo}${ultimo.datos.muerto ? ', muerto' : ''})`);
      } else {
        pana('combate real', `${14} pulsaciones sin evento de combate`);
      }
    }

    // 4. Botín: drop plantado en celda vecina, pisarlo por teclado
    const setupBotin = await evaluar(h, SETUP_BOTIN);
    if (!setupBotin?.ok) {
      pana('escenario de botín', 'sin celda vecina libre');
    } else {
      const antes = (await snapshot(h)).inventario.mochila.pocion_vida ?? 0;
      const seqAntes = (await snapshot(h)).eventos.length ? (await snapshot(h)).eventos.at(-1).seq : 0;
      await pulsar(h, setupBotin.key);
      await SLEEP(450);
      s = await snapshot(h);
      const recogido = s.eventos.find((e) => e.tipo === 'botin' && e.seq > seqAntes);
      const despues = s.inventario.mochila.pocion_vida ?? 0;
      if (recogido && despues === antes + 2) pase(`botín recogido: pocion_vida ${antes} → ${despues}`);
      else pana('botín recogido', `evento=${!!recogido} pocion_vida ${antes} → ${despues}`);
    }

    // 5. Casa: usar_casa por el portal legítimo
    const nodoAntes = (await snapshot(h)).sesion.nodoActivoId;
    const casa = await usarCasa(h);
    if (casa.ok) {
      const nodoDespues = casa.estado.sesion.nodoActivoId;
      if (nodoDespues !== nodoAntes) pase(`usar_casa: nodo ${nodoAntes} → ${nodoDespues}`);
      else pana('usar_casa cambia de nodo', `sigue en ${nodoDespues}`);
      if (casa.estado.entorno.casa.existe) pase('casa del agente existe (persistida en el dispositivo)');
      else pana('casa del agente existe');
    } else {
      pana('usar_casa', JSON.stringify(casa));
    }

    const casaAntes = await evaluar(h, `(() => { const c = window.game.housing.cargarCasa(); return c ? { id: c.id } : null; })()`);
    const nodoMundo = nodoAntes;

    // Persistencia entre relanzamientos (mismo perfil de navegador y mismo origen:
    // el puerto de preview se reutiliza porque localStorage es por origen).
    const puerto = h.puertoPreview;
    await cerrar(h);
    await SLEEP(400);
    h = await lanzar({ perfil, mantenerPerfil: true, puertoPreview: puerto });
    s = await iniciarSolo(h, 'facil');
    if (s.entorno.casa.existe) pase('casa persiste tras relanzar (mismo perfil)');
    else pana('casa persiste tras relanzar');
    const casaDespues = await evaluar(h, `(() => { const c = window.game.housing.cargarCasa(); return c ? { id: c.id } : null; })()`);
    if (casaAntes?.id && casaDespues?.id === casaAntes.id) pase(`misma casa persistida (${casaDespues.id})`);
    else pana('misma casa persistida', `antes=${casaAntes?.id} después=${casaDespues?.id}`);
    console.log(`  [info] nodo de mundo 1.ª sesión: ${nodoMundo}; 2.ª sesión: ${s.sesion.nodoActivoId}`);
  } catch (e) {
    pana('secuencia del smoke', `— ${e.stack ?? e.message}`);
  } finally {
    if (h) await cerrar(h);
    try { rmSync(perfil, { recursive: true, force: true }); } catch { /* sin permiso */ }
  }

  console.log(fallos === 0 ? '\nAGENTE_OK' : `\nAGENTE_FAIL_${fallos}`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('[agente] ERROR FATAL:', e);
  process.exit(1);
});
