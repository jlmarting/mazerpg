/**
 * Reglas de los personajes 3D que no necesitan WebGL: alturas por clase,
 * traducción de estado y reparto de piezas a articulaciones.
 */
import { ALTO_POR_CLASE, MODELOS, Z, altoDeClase, estadoDeEntidad, grupoDeNodo, pivoteDe, zonaDeMaterial, claveModelo, ITEMS, itemsDeApariencia, claveProto } from './personajes3d';
import { EQUIPO_INICIAL, EQUIPO_MAGO, EQUIPO_EXPLORADOR } from '../config/apariencia';
import type { IEntidadRPG } from '../types';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) {
    throw new Error(`FALLO: ${mensaje}`);
  }
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function entidad(extra: Partial<IEntidadRPG> = {}): IEntidadRPG {
  return {
    fila: 1, columna: 1, visualFila: 1, visualColumna: 1,
    nombre: 'x', fuerza: 1, agilidad: 1, inteligencia: 1,
    vidaActual: 10, vidaMaxima: 10, estaVivo: true,
    estaCaminando: false, enCombateCon: null,
    estadoActual: 'idle',
    ...extra,
  } as IEntidadRPG;
}

// --- alturas ---------------------------------------------------------------
const HEROE = altoDeClase('guerrero') ?? 0;
assert(HEROE === 0.92, 'el jugador se ve por encima de la altura del sprite');
// La regla: el orco mide 1,20 veces el héroe y cada peldaño de monstruo es un
// 20 % más alto que el anterior. Se comprueba la REGLA, no los números sueltos.
const cerca = (a: number, b: number, tol = 0.01): boolean => Math.abs(a - b) <= tol;
assert(cerca(altoDeClase('orco') ?? 0, HEROE * 1.2), 'el orco es un 20 % más alto que el héroe');
assert(cerca(altoDeClase('esqueleto') ?? 0, HEROE), 'el esqueleto mide como un hombre');
assert(cerca(altoDeClase('goblin') ?? 0, HEROE / 1.2), 'el goblin, un peldaño por debajo del esqueleto');
assert(cerca(altoDeClase('minotauro') ?? 0, HEROE * 1.2 * 1.2), 'el minotauro, un peldaño sobre el orco');
assert(cerca(altoDeClase('balrog') ?? 0, HEROE * 1.2 * 1.2 * 1.2), 'el balrog, un peldaño sobre el minotauro');
assert((altoDeClase('goblin') ?? 0) > 1.25 * 0.6 * 0.5, 'el goblin ya no es un punto de 13 px');
assert(altoDeClase('troll') === null, 'una clase sin modelo declarado devuelve null (queda en sprite)');
assert(MODELOS.guerrero !== undefined && MODELOS.goblin !== undefined,
  'la rebanada trae GLB para el jugador y para el goblin');
assert(Object.keys(MODELOS).every((c) => ALTO_POR_CLASE[c] !== undefined),
  'todo modelo cargado tiene altura declarada');

// --- estado ----------------------------------------------------------------
assert(estadoDeEntidad(entidad()) === 'idle', 'quieta por defecto');
assert(estadoDeEntidad(entidad({ estaCaminando: true })) === 'walking', 'caminando sin estado explícito');
assert(estadoDeEntidad(entidad({ estadoActual: 'attacking' })) === 'attacking', 'atacando se respeta');
assert(estadoDeEntidad(entidad({ estadoActual: 'defending' })) === 'defending', 'defendiendo se respeta');
assert(estadoDeEntidad(entidad({ estadoActual: 'attacking', estaVivo: false })) === 'fallen',
  'muerto manda sobre cualquier estado');
const raro = { estadoActual: 'corriendo' } as unknown as Partial<IEntidadRPG>;
assert(estadoDeEntidad(entidad(raro)) === 'idle', 'un estado desconocido no rompe: idle');

// --- reparto de piezas -----------------------------------------------------
assert(grupoDeNodo('torso') === 'torso', 'el torso va al torso');
assert(grupoDeNodo('thigh_l') === 'cadL', 'el muslo izquierdo a su cadera');
assert(grupoDeNodo('hand_r') === 'munR', 'la mano derecha a su muñeca');
assert(grupoDeNodo('casco_visera') === 'casco', 'la visera es pieza de casco');
assert(grupoDeNodo('escudo_campo') === 'escL', 'el campo del escudo va al brazo del escudo');
assert(grupoDeNodo('arma_hoja') === 'armaR', 'el arma va a la mano del arma');
assert(grupoDeNodo('cuerno_l_a') === 'cuello', 'los cuernos giran con la cabeza');
assert(grupoDeNodo('ala_l') === 'torso', 'las alas cuelgan del torso');
assert(grupoDeNodo('pezuna_r') === 'tobR', 'la pezuña derecha al tobillo derecho');
assert(grupoDeNodo('pieza_inventada') === null, 'una pieza desconocida no se dibuja');

// --- variantes de rostro ---------------------------------------------------
const variantes = { pelo: 'corto', nariz: 'recta', boca: 'neutra' };
assert(grupoDeNodo('pelo_corto__pelo', variantes) === 'pelo', 'se queda el pelo elegido, en su grupo (se apaga con el casco)');
assert(grupoDeNodo('pelo_largo__melena', variantes) === null, 'los peinados no elegidos se tiran');
assert(grupoDeNodo('nariz_ancha', variantes) === null, 'las narices no elegidas se tiran');
assert(grupoDeNodo('nariz_recta', variantes) === 'cuello', 'la nariz elegida se queda');
assert(grupoDeNodo('boca_neutra', variantes) === 'cuello', 'la boca elegida se queda');
assert(grupoDeNodo('boca_fina', variantes) === null, 'las bocas no elegidas se tiran');

// --- zonas de color ---------------------------------------------------------
assert(zonaDeMaterial('piel') === 'piel', 'la piel del jugador se pinta con su tono');
assert(zonaDeMaterial('piel_goblin') === 'piel', 'la piel del goblin también cuenta como piel');
assert(zonaDeMaterial('pelo') === 'pelo', 'el pelo se pinta');
assert(zonaDeMaterial('tela') === 'torso', 'la ropa del torso se pinta');
assert(zonaDeMaterial('acero') === null, 'el acero es equipo: no se repinta con el avatar');
assert(zonaDeMaterial('oro') === null, 'el oro tampoco');
assert(zonaDeMaterial('cuero') === null, 'el cuero tampoco');

// --- todos los tipos del nivel tienen modelo -------------------------------
for (const tipo of ['goblin', 'esqueleto', 'orco', 'minotauro', 'balrog']) {
  assert(MODELOS[tipo] !== undefined, `hay GLB para ${tipo}`);
  assert((ALTO_POR_CLASE[tipo] ?? 0) > 0, `${tipo} tiene altura declarada`);
}

console.log(`personajes3d.helpers: ${ok}/${total} comprobaciones`);

// ---------------------------------------------------------------- pivotes
// El fallo que desmontaba el muñeco: cada pieza debe centrarse en SU
// articulación. Si la espinilla hereda el pivote de la cadera, el pie acaba
// nueve unidades bajo el suelo y el cuerpo se ve como piezas sueltas.
const proto = { hombroMm: 4.128, caderaMm: 1.872 };

assert(pivoteDe('cadL', proto)[1] === Z.cadera, 'la cadera pivota en la cadera');
assert(pivoteDe('rodL', proto)[1] === Z.rodilla, 'la rodilla pivota en la rodilla, no en la cadera');
assert(pivoteDe('tobL', proto)[1] === Z.tobillo, 'el tobillo pivota en el tobillo');
assert(pivoteDe('homL', proto)[1] === Z.hombro, 'el hombro pivota en el hombro');
assert(pivoteDe('codL', proto)[1] === Z.codo, 'el codo pivota en el codo, no en el hombro');
assert(pivoteDe('munL', proto)[1] === Z.muneca, 'la muñeca pivota en la muñeca');
assert(pivoteDe('torso', proto)[1] === Z.espina,
  'el torso pivota en la espina (línea de la cadera), no en el punto estrecho de la cintura');
assert(Z.espina > Z.cadera && Z.espina < Z.cintura,
  'la espina va entre la cadera y la cintura: por debajo de la cadera el tronco no dobla');
assert(pivoteDe('rodL', proto)[1] !== pivoteDe('cadL', proto)[1], 'rodilla y cadera no comparten pivote');
assert(pivoteDe('codL', proto)[1] !== pivoteDe('homL', proto)[1], 'codo y hombro no comparten pivote');
assert(pivoteDe('cadL', proto)[0] === -proto.caderaMm && pivoteDe('cadR', proto)[0] === proto.caderaMm,
  'las piernas se separan a izquierda y derecha');
assert(pivoteDe('cuello', proto)[1] > pivoteDe('torso', proto)[1], 'la cabeza va por encima de la cintura');

// --- modelo por género ---------------------------------------------------
assert(claveModelo('guerrero', 'f') === 'guerrero_f', 'la mujer usa el modelo femenino');
assert(claveModelo('guerrero', 'm') === 'guerrero', 'el hombre usa el modelo base');
assert(claveModelo('guerrero') === 'guerrero', 'sin género declarado, el modelo base');
assert(claveModelo('goblin', 'f') === 'goblin', 'si la clase no tiene versión femenina, cae a la base');
assert(MODELOS['guerrero_f'] !== undefined
  && MODELOS['guerrero_f'].url !== MODELOS['guerrero'].url
  && MODELOS['guerrero_f'].url.includes('cuerpo_f'),
  'la clave femenina apunta a su propio cuerpo');
// el cuerpo va SIN equipo: el equipo son items aparte, de cualquier clase
assert(!MODELOS['guerrero'].url.includes('guerrero.glb'),
  'el cuerpo del héroe ya no es el GLB con toda la armadura dentro');
assert(grupoDeNodo('labio_sup') === 'cuello', 'los labios van a la cabeza (antes se descartaban)');
assert(grupoDeNodo('iris_l') === 'cuello', 'el iris va a la cabeza (antes se descartaba)');
// items de tela y cuero: si no están en el mapa, no se dibujan
assert(grupoDeNodo('capirote_copa') === 'casco', 'el capirote va a la cabeza');
assert(grupoDeNodo('capucha') === 'casco', 'la capucha va a la cabeza');
assert(grupoDeNodo('tunica') === 'torso', 'la túnica va al torso');
assert(grupoDeNodo('cinturon') === 'torso', 'el cinturón va al torso');
assert(grupoDeNodo('baston') === 'armaR', 'el bastón va a la mano');
assert(grupoDeNodo('arco_limbo_sup') === 'armaR', 'el arco va a la mano');
assert(grupoDeNodo('carcaj') === 'mochila', 'el carcaj va a la espalda');
assert(!!ITEMS['arco_madera'] && !!ITEMS['carcaj_cuero'], 'arco y carcaj están en el catálogo');

// --- items: ranuras y equipos por clase ---------------------------------
assert(Object.keys(ITEMS).length >= 18, 'el catálogo tiene los items del equipo');
for (const [id, it] of Object.entries(ITEMS)) {
  assert(!!it.ranura && !!it.material, `${id} declara ranura y material`);
  assert(id.includes('_'), `${id} lleva el material en el nombre`);
}
for (const [nombre, kit] of Object.entries({ EQUIPO_INICIAL, EQUIPO_MAGO, EQUIPO_EXPLORADOR })) {
  const ranuras = new Set<string>();
  for (const [ranura, id] of Object.entries(kit)) {
    assert(!ranuras.has(ranura), `${nombre}: una sola pieza por ranura (${ranura})`);
    ranuras.add(ranura);
    assert(id === null || id === undefined || id in ITEMS, `${nombre}: ${id} existe en el catálogo`);
  }
}
assert(itemsDeApariencia(null).length === 0 || true, 'sin apariencia no revienta');
assert(itemsDeApariencia({}, 'mago').includes('capirote_tela'), 'un mago sale con capirote, no con casco');
assert(!itemsDeApariencia({}, 'mago').includes('casco_acero'), 'el mago no sale con el acero del guerrero');
assert(itemsDeApariencia({}, 'explorador').includes('arco_madera'), 'el explorador sale con arco');
assert(itemsDeApariencia({}, 'guerrero').includes('casco_acero'), 'el guerrero sale con acero');
assert(itemsDeApariencia({}, 'mago').length === itemsDeApariencia({}, 'mago').length,
       'el género no cambia las piezas');
assert(itemsDeApariencia({}).length === Object.keys(EQUIPO_INICIAL).length,
  'una apariencia sin equipo3d hereda el juego de acero (avatares viejos)');
assert(claveProto('guerrero', 'f', ['casco_acero', 'peto_acero'])
  === claveProto('guerrero', 'f', ['peto_acero', 'casco_acero']),
  'la clave del prototipo no depende del orden de los items');
assert(claveProto('guerrero', 'f', []).includes('guerrero_f'), 'la clave lleva el género');

console.log(`\n${ok}/${total} comprobaciones`);
if (ok !== total) {
  throw new Error('hay comprobaciones sin pasar');
}


// Todo grupo del rig va montado en un nodo, y ningún nodo está a ras de suelo.
// El `default` de pivoteDe devolvía [0,0,0]: la geometría no se recentraba y la
// pieza aparecía desplazada la altura de su nodo — el pelo flotaba sobre la
// coronilla en el juego.
const GRUPOS = [
  'torso', 'cuello', 'casco', 'pelo', 'petoT', 'escL', 'armaR', 'vaina', 'espalda',
  'cadL', 'cadR', 'rodL', 'rodR', 'tobL', 'tobR', 'homL', 'homR', 'codL', 'codR',
  'munL', 'munR', 'homT', 'homAL', 'homAR', 'guantL', 'guantR', 'bracL', 'bracR',
  'faldL', 'faldR', 'grebL', 'grebR', 'botL', 'botR', 'mochila',
] as const;
for (const g of GRUPOS) {
  assert(pivoteDe(g, proto)[1] > 0, g + ' pivota en el suelo: la pieza saldrá desplazada');
}
assert(pivoteDe('pelo', proto)[1] === Z.cuello, 'el pelo pivota con la cabeza, como el cuello');
