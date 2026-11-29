/**
 * Arnés de reglas Firestore contra el emulador (REST sin auth = request.auth null).
 *
 * Uso: npm run test:rules
 *   → firebase emulators:exec --only firestore --project demo-mazerpg "node scripts/rules_test.mjs"
 *
 * Espera que las reglas endurecidas rechacen forma desconocida y rutas no
 * declaradas. Con las reglas abiertas previas, varios casos fallan (rojo).
 */

const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8089';
const PROYECTO = process.env.GCLOUD_PROJECT || 'demo-mazerpg';
const BASE = `http://${HOST}/v1/projects/${PROYECTO}/databases/(default)/documents`;

function valor(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, val] of Object.entries(v)) fields[k] = valor(val);
    return { mapValue: { fields } };
  }
  throw new Error(`valor no soportado: ${typeof v}`);
}

function cuerpo(datos) {
  const fields = {};
  for (const [k, v] of Object.entries(datos)) fields[k] = valor(v);
  return JSON.stringify({ fields });
}

async function pedir(metodo, ruta, datos, mascara) {
  let url = `${BASE}/${ruta}`;
  if (mascara && mascara.length > 0) {
    const qs = mascara.map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join('&');
    url += `?${qs}`;
  }
  return fetch(url, {
    method: metodo,
    headers: datos ? { 'content-type': 'application/json' } : undefined,
    body: datos ? cuerpo(datos) : undefined,
  });
}

let total = 0;
let ok = 0;
const fallos = [];

async function esperar(nombre, estado, accion) {
  total++;
  try {
    const res = await accion();
    const texto = await res.text();
    if (res.status !== estado) {
      throw new Error(`esperaba ${estado}, recibió ${res.status}: ${texto.slice(0, 240)}`);
    }
    ok++;
    console.log(`ok ${total} - ${nombre}`);
  } catch (e) {
    fallos.push(nombre);
    console.error(`FALLO ${total} - ${nombre}: ${e.message}`);
  }
}

function partida(extra = {}) {
  return {
    hostId: 'h1',
    hostNick: 'Host',
    hostEpoch: 1,
    playerId: 'h1',
    creacion: 1,
    numJugadores: 1,
    estado: 'activa',
    lastSeen: 1,
    jugadores: { h1: { playerId: 'h1', nick: 'Host', ultimaVez: 1 } },
    ...extra,
  };
}

function mundo(extra = {}) {
  return {
    gen: { nombre: 'mazmorra', version: 1, seed: 123, params: {} },
    ownerId: null,
    createdAt: 1,
    updatedAt: 1,
    ultimaCompactacionTick: 0,
    ...extra,
  };
}

function delta(extra = {}) {
  return {
    fmt: 1,
    nodoId: 'n1',
    fila: 1,
    columna: 2,
    autoria: 'h1',
    tick: 1,
    cambio: { tipo: 'cavar' },
    ...extra,
  };
}

function ficha(extra = {}) {
  return {
    nick: 'Héroe',
    clase: 'guerrero',
    apariencia: {
      formato: 1,
      zonas: { piel: '#ffffff', pelo: '#000000', torso: '#111111', piernas: '#222222' },
      genero: 'm',
      piezas: { pelo: null, torso: null, piernas: null, casco: null },
    },
    genero: 'm',
    inventario: null,
    actualizado: 1,
    ...extra,
  };
}

async function main() {
  await esperar('partida válida se crea', 200, () => pedir('PATCH', 'partidas/p1', partida()));
  await esperar('partida con campo desconocido se rechaza', 403, () =>
    pedir('PATCH', 'partidas/p2', partida({ extra: 'no' })),
  );
  await esperar('partida sin hostId se rechaza', 403, () => {
    const { hostId, ...sinHost } = partida();
    return pedir('PATCH', 'partidas/p3', sinHost);
  });
  await esperar('update de latido se permite', 200, () =>
    pedir('PATCH', 'partidas/p1', { numJugadores: 2, lastSeen: 2 }, ['numJugadores', 'lastSeen']),
  );
  await esperar('listado de partidas se permite', 200, () => pedir('GET', 'partidas?pageSize=5'));

  await esperar('mundo válido se crea', 200, () => pedir('PATCH', 'partidas/p1/mundos/n1', mundo()));
  await esperar('mundo con campo desconocido se rechaza', 403, () =>
    pedir('PATCH', 'partidas/p1/mundos/n2', mundo({ extra: true })),
  );

  await esperar('delta válido se crea', 200, () => pedir('PATCH', 'partidas/p1/mundos/n1/deltas/d1', delta()));
  await esperar('delta con nodoId de otra ruta se rechaza', 403, () =>
    pedir('PATCH', 'partidas/p1/mundos/n1/deltas/d2', delta({ nodoId: 'n2' })),
  );
  await esperar('delta con campo desconocido se rechaza', 403, () =>
    pedir('PATCH', 'partidas/p1/mundos/n1/deltas/d3', delta({ extra: 1 })),
  );
  await esperar('delta con fmt distinto se rechaza', 403, () =>
    pedir('PATCH', 'partidas/p1/mundos/n1/deltas/d4', delta({ fmt: 2 })),
  );

  await esperar('conexión válida se crea', 200, () =>
    pedir('PATCH', 'partidas/p1/conexiones/c1', { id: 'g1', nick: 'Guest' }),
  );
  await esperar('conexión con campo desconocido se rechaza', 403, () =>
    pedir('PATCH', 'partidas/p1/conexiones/c2', { id: 'g2', nick: 'Guest', extra: 1 }),
  );
  await esperar('candidato ICE válido se crea', 200, () =>
    pedir('PATCH', 'partidas/p1/conexiones/c1/iceCandidatesHost/i1', {
      candidate: 'candidate:1 1 UDP 1 192.168.1.2 5000 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
      usernameFragment: null,
    }),
  );
  await esperar('borrado de conexión se permite', 200, () =>
    pedir('DELETE', 'partidas/p1/conexiones/c1'),
  );

  await esperar('ficha de jugador válida se crea', 200, () =>
    pedir('PATCH', 'partidas/p1/jugadores/j1', ficha()),
  );
  await esperar('ficha sin clase se rechaza', 403, () => {
    const { clase, ...sinClase } = ficha();
    return pedir('PATCH', 'partidas/p1/jugadores/j2', sinClase);
  });

  await esperar('subcolección no declarada se rechaza', 403, () =>
    pedir('PATCH', 'partidas/p1/otra/x', { a: 1 }),
  );
  await esperar('árbol fuera de /partidas se rechaza', 403, () =>
    pedir('PATCH', 'otra/x', { a: 1 }),
  );

  console.log(`\n${ok}/${total} casos OK`);
  if (fallos.length > 0) {
    console.error(`Fallos: ${fallos.join(' · ')}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
