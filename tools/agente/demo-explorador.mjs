/**
 * Demo del jugador agéntico: un explorador autónomo (sin LLM) sobre el cliente real.
 *
 * Usa el mismo driver que el servidor MCP: lee estado/mapa, navega con BFS,
 * combate embistiendo enemigos reales, recoge botín, entra en su casa y sale.
 * Sirve como prueba viva de que Hermes (u otro agente) tiene con qué jugar.
 *
 * Uso: node tools/agente/demo-explorador.mjs [--pasos 60]
 */
import { lanzar, cerrar, iniciarSolo, configurarPersonaje, snapshot, mapa, pulsar, mover, usarCasa, SLEEP } from './driver.mjs';

const arg = (nombre, porDefecto) => {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? Number(process.argv[i + 1]) : porDefecto;
};
const MAX_PASOS = arg('pasos', 60);

const BIT_TRANSITABLE = 16;
const BITS_MURO = { arriba: 1, abajo: 2, izquierda: 4, derecha: 8 };

function vecinos(m, f, c) {
  const bits = m.celdas[f]?.[c] ?? 0;
  const libres = [];
  if (!(bits & BITS_MURO.arriba) && f > 0 && (m.celdas[f - 1][c] & BIT_TRANSITABLE)) libres.push([f - 1, c, 'arriba']);
  if (!(bits & BITS_MURO.abajo) && f + 1 < m.filas && (m.celdas[f + 1][c] & BIT_TRANSITABLE)) libres.push([f + 1, c, 'abajo']);
  if (!(bits & BITS_MURO.izquierda) && c > 0 && (m.celdas[f][c - 1] & BIT_TRANSITABLE)) libres.push([f, c - 1, 'izquierda']);
  if (!(bits & BITS_MURO.derecha) && c + 1 < m.columnas && (m.celdas[f][c + 1] & BIT_TRANSITABLE)) libres.push([f, c + 1, 'derecha']);
  return libres;
}

/** BFS: primer paso (dirección) desde `desde` hasta `hasta`, o null si no es alcanzable. */
function primerPaso(m, [f0, c0], [ft, ct]) {
  const clave = (f, c) => f * m.columnas + c;
  const prev = new Map();
  const visto = new Set([clave(f0, c0)]);
  const cola = [[f0, c0]];
  while (cola.length) {
    const [f, c] = cola.shift();
    if (f === ft && c === ct) break;
    for (const [nf, nc, dir] of vecinos(m, f, c)) {
      const k = clave(nf, nc);
      if (visto.has(k)) continue;
      visto.add(k);
      prev.set(k, [f, c, dir]);
      cola.push([nf, nc]);
    }
  }
  const kt = clave(ft, ct);
  if (!visto.has(kt)) return null;
  let k = kt;
  while (true) {
    const p = prev.get(k);
    if (!p) return null;
    const [pf, pc, dir] = p;
    if (pf === f0 && pc === c0) return dir;
    k = clave(pf, pc);
  }
}

async function main() {
  const h = await lanzar({});
  let acciones = 0;
  const resumen = { pasos: 0, combates: 0, botines: 0, danoRecibido: 0 };
  try {
    await iniciarSolo(h, 'facil');
    await configurarPersonaje(h, { nombre: 'Hermes', clase: 'explorador', color: '#33aa77' });
    await SLEEP(300);

    let s = await snapshot(h);
    let m = await mapa(h);
    const seq0 = s.eventos.length ? s.eventos.at(-1).seq : 0;
    console.log(`[demo] Hermes en (${s.personaje.fila},${s.personaje.columna}) · vida ${s.personaje.vidaActual}/${s.personaje.vidaMaxima} · ${s.entorno.enemigos.length} enemigos vivos`);

    let sinObjetivo = 0;
    while (acciones < MAX_PASOS && !s.sesion.juegoTerminado) {
      const fila = s.personaje.fila;
      const columna = s.personaje.columna;

      // 1) Enemigo adyacente: embestir (el combate se resuelve por rondas).
      const adyacente = s.entorno.enemigos.find((e) => e.distancia === 1);
      if (adyacente) {
        const df = adyacente.fila - fila;
        const dc = adyacente.columna - columna;
        const dir = df === -1 ? 'arriba' : df === 1 ? 'abajo' : dc === -1 ? 'izquierda' : 'derecha';
        await pulsar(h, dir === 'arriba' ? 'ArrowUp' : dir === 'abajo' ? 'ArrowDown' : dir === 'izquierda' ? 'ArrowLeft' : 'ArrowRight');
        acciones++;
        await SLEEP(400);
        s = await snapshot(h);
        const nuevos = s.eventos.filter((e) => e.seq > seq0 && e.tipo === 'combate').length;
        if (nuevos > resumen.combates) {
          const ultimo = s.eventos.filter((e) => e.tipo === 'combate').at(-1);
          resumen.combates = nuevos;
          if (ultimo?.datos?.objetivo === 'Hermes') resumen.danoRecibido += Number(ultimo.datos.dano ?? 0);
          console.log(`[demo] combate con ${ultimo?.datos?.objetivo} (-${ultimo?.datos?.dano} HP)`);
        }
        continue;
      }

      // 2) Objetivo: enemigo más cercano o botín más cercano.
      const objetivos = [];
      for (const e of s.entorno.enemigos) objetivos.push({ tipo: 'enemigo', fila: e.fila, columna: e.columna, distancia: e.distancia });
      for (const d of s.entorno.drops) objetivos.push({ tipo: 'botin', fila: d.fila, columna: d.columna, distancia: d.distancia });
      objetivos.sort((a, b) => a.distancia - b.distancia);
      const objetivo = objetivos[0] ?? null;

      let dir = null;
      if (objetivo) dir = primerPaso(m, [fila, columna], [objetivo.fila, objetivo.columna]);

      if (!dir) {
        // 3) Sin objetivo alcanzable: explorar (vecino libre al azar determinista).
        const libres = vecinos(m, fila, columna);
        if (libres.length === 0) { sinObjetivo++; if (sinObjetivo > 5) break; await SLEEP(250); continue; }
        dir = libres[acciones % libres.length][2];
      }

      const antes = s.inventario.mochila;
      const r = await mover(h, dir, 1);
      acciones++;
      await SLEEP(160);
      s = await snapshot(h);
      if (r.movido) {
        resumen.pasos++;
        console.log(`[demo] paso ${dir} → (${s.personaje.fila},${s.personaje.columna})`);
      } else {
        console.log(`[demo] bloqueado en ${dir}, replanificando`);
        await SLEEP(150);
      }
      const botin = s.eventos.filter((e) => e.seq > seq0 && e.tipo === 'botin');
      if (botin.length > resumen.botines) {
        resumen.botines = botin.length;
        const items = botin.at(-1)?.datos?.items ?? [];
        console.log(`[demo] botín: ${items.map((i) => `${i.id}×${i.cantidad}`).join(', ')}`);
      }
      if (JSON.stringify(antes) !== JSON.stringify(s.inventario.mochila) && !botin.length) {
        console.log('[demo] inventario cambiado');
      }
      if (s.entorno.enemigos.length === 0 && s.entorno.drops.length === 0) {
        console.log('[demo] zona despejada');
        break;
      }
      // Refrescar mapa (por si cambia de nodo o se cava).
      m = await mapa(h);
    }

    // 4) Habitar su casa (mundo persistente del agente).
    const casa = await usarCasa(h);
    console.log(casa.ok ? `[demo] entra en su casa (${casa.estado.sesion.nodoActivoId})` : `[demo] casa no disponible: ${casa.error ?? ''}`);

    console.log('\n[demo] --- resumen ---');
    console.log(`acciones=${acciones} pasos=${resumen.pasos} combates=${resumen.combates} botines=${resumen.botines} dañoRecibido=${resumen.danoRecibido}`);
    console.log(`vida final=${s.personaje.vidaActual}/${s.personaje.vidaMaxima} xp=${s.personaje.puntosExperiencia} nodo=${s.sesion.nodoActivoId}`);
  } finally {
    await cerrar(h);
  }
  console.log('DEMO_OK');
}

main().catch((e) => {
  console.error('[demo] ERROR FATAL:', e);
  process.exit(1);
});
