/**
 * Personajes 3D — rebanada vertical (rama experimental).
 *
 * Un GLB por clase, generado con `forja.py`. Aquí se carga, se fusiona por
 * segmento y se articula igual que en el banco `~/mazerpg-lab/anim.html`.
 *
 * Reglas de la casa que respeta este módulo:
 *  - Un material por personaje, con colores de vértice (como `props3d`).
 *  - Nada de PBR: Lambert, que es lo que usa la mazmorra.
 *  - Si el modelo no está cargado o la clase no tiene GLB, el que dibuja es
 *    el sprite de siempre. Este módulo nunca deja la escena vacía.
 *
 * Espacio interno: milímetros. El GLB se escala ×1000 al entrar (la forja
 * trabaja en metros) y el rig lleva la escala final a celdas.
 */
import * as THREE from 'three';
import type { GLTFLoader as CargadorGLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { mergeGeometries as FusionarGeometrias } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { IEntidadRPG } from '../types';
import type { RanuraEquipo } from '../core/avatarTintes';
import { EQUIPO_INICIAL, EQUIPO_POR_CLASE } from '../config/apariencia';

/**
 * Cargador y fusionador se importan en diferido: con la bandera apagada este
 * módulo no añade ni un byte al paquete del juego (son ~250 KB minificados).
 */
interface Utilidades {
  cargador: typeof CargadorGLTF;
  fusionar: typeof FusionarGeometrias;
}
let utilidades: Utilidades | null = null;
async function cargarUtilidades(): Promise<Utilidades> {
  if (utilidades) return utilidades;
  const [gltf, geo] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/utils/BufferGeometryUtils.js'),
  ]);
  utilidades = { cargador: gltf.GLTFLoader, fusionar: geo.mergeGeometries };
  return utilidades;
}

export type EstadoPersonaje = 'idle' | 'walking' | 'attacking' | 'defending' | 'fallen';

/**
 * Bandera de la funcionalidad, fuera de `GameConfig` a propósito: la rama es
 * experimental y se enciende sin tocar la configuración del juego.
 *   ?p3d=1                       (una vez, por URL)
 *   localStorage.mazerpg.p3d=1   (persistente)
 */
let bandera: boolean | null = null;
export function personajes3dActivos(): boolean {
  if (bandera !== null) return bandera;
  if (typeof window === 'undefined') return (bandera = false);
  const url = new URLSearchParams(window.location.search).get('p3d');
  const guardado = window.localStorage?.getItem('mazerpg.p3d');
  bandera = url === '1' || (url === null && guardado === '1');
  if (url === '1') window.localStorage?.setItem('mazerpg.p3d', '1');
  if (url === '0') window.localStorage?.removeItem('mazerpg.p3d');
  return bandera;
}

type GrupoRig =
  | 'pelvis'
  | 'torso' | 'cuello' | 'casco' | 'petoT' | 'escL' | 'armaR' | 'vaina' | 'espalda'
  | 'cadL' | 'cadR' | 'rodL' | 'rodR' | 'tobL' | 'tobR'
  | 'homL' | 'homR' | 'codL' | 'codR' | 'munL' | 'munR'
  // piezas de armadura con grupo propio: cuelgan del mismo hueso que el miembro
  // que cubren, para poder apagarlas sin quedarse sin brazo.
  | 'pelo'
  | 'homT' | 'homAL' | 'homAR' | 'guantL' | 'guantR'
  | 'bracL' | 'bracR' | 'faldL' | 'faldR'
  | 'grebL' | 'grebR' | 'botL' | 'botR' | 'mochila';

/**
 * Altura de la figura en celdas. Los NPC pequeños van a la altura de su sprite
 * (15 px de 32 ⇒ ≈0,27 celdas); minotauro y balrog se suben por ser jefes.
 * El juego multiplica además por `entidad.escalaVisual`.
 */
/**
 * Altura REAL de cada clase, en celdas. El héroe mide 0,92 y a partir de ahí
 * cada peldaño de monstruo es un 20 % más alto que el anterior:
 *
 *   goblin 0,767  <  esqueleto 0,920  <  orco 1,104  <  minotauro 1,325  <  balrog 1,590
 *   (0,83×)          (1,00× el héroe)     (1,20× el héroe)  (1,44×)           (1,73×)
 *
 * El orco a 1,20× el héroe es la referencia acordada; el resto sale de la
 * misma regla, no de números elegidos uno a uno.
 */
export const ALTO_POR_CLASE: Readonly<Record<string, number>> = {
  guerrero: 0.92,
  // La heroína es un 8% más baja que el héroe: mismo esqueleto y misma
  // referencia (0,92 × 0,92), no un número elegido a mano.
  guerrero_f: 0.846,
  explorador: 0.92,
  mago: 0.92,
  // Las versiones femeninas son un 8% más bajas, igual que la heroína.
  explorador_f: 0.846,
  mago_f: 0.846,
  goblin: 0.767,
  esqueleto: 0.920,
  orco: 1.104,
  minotauro: 1.325,
  balrog: 1.590,
};

/** Alturas de las articulaciones, en unidades de forja (comunes a todos los tipos). */
export const Z = {
  // Esqueleto de 6,5 cabezas: las piernas son la mitad del cuerpo y el cuello
  // mide 0,3 cabezas. Tiene que coincidir EXACTAMENTE con la Z de la forja o
  // las piezas se separan de sus huesos.
  tobillo: 1.05, rodilla: 7.6, cadera: 13.9, espina: 14.2, cintura: 16.9, codo: 16.3,
  hombro: 21.7, muneca: 11.9, cuello: 21.9,
} as const;

interface EsqueletoClase {
  readonly url: string;
  /** `hombro_x = hombros × 0,96` en la forja. */
  readonly hombroX: number;
  /** `cadera_x = cadera × 0,60` en la forja. */
  readonly caderaX: number;
  /** Variantes de rostro que se quedan; el resto se descarta al fusionar. */
  readonly variantes: { pelo: string; nariz: string; boca: string };
}

export const MODELOS: Readonly<Record<string, EsqueletoClase>> = {
  guerrero: {
    // Cuerpo SIN equipo: el equipo son items aparte (carpeta items/).
    url: 'modelos/cuerpo_m.glb',
    hombroX: 3.475,
    caderaX: 1.872,
    variantes: { pelo: 'corto', nariz: 'recta', boca: 'neutra' },
  },
  // Mismo rig y mismo alto que el guerrero, pero cara y silueta propias: ojos
  // mucho mas grandes, labios llenos, ceja fina, hombros estrechos, cadera
  // ancha y el pelo largo. Se elige por `apariencia.genero`.
  guerrero_f: {
    url: 'modelos/cuerpo_f.glb',
    // hombros 2,95 × 0,96 y cadera 3,85 × 0,60 del perfil `f` de la forja.
    hombroX: 2.832,
    caderaX: 2.31,
    variantes: { pelo: 'largo', nariz: 'recta', boca: 'neutra' },
  },
  // Explorador y mago comparten cuerpo con el héroe: lo que cambia es el
  // equipo inicial. El cuerpo es uno; la clase la define lo que llevas puesto.
  explorador: {
    url: 'modelos/cuerpo_m.glb',
    hombroX: 3.475,
    caderaX: 1.872,
    variantes: { pelo: 'corto', nariz: 'recta', boca: 'neutra' },
  },
  explorador_f: {
    url: 'modelos/cuerpo_f.glb',
    hombroX: 2.832,
    caderaX: 2.31,
    variantes: { pelo: 'largo', nariz: 'recta', boca: 'neutra' },
  },
  mago: {
    url: 'modelos/cuerpo_m.glb',
    hombroX: 3.475,
    caderaX: 1.872,
    variantes: { pelo: 'corto', nariz: 'recta', boca: 'neutra' },
  },
  mago_f: {
    url: 'modelos/cuerpo_f.glb',
    hombroX: 2.832,
    caderaX: 2.31,
    variantes: { pelo: 'largo', nariz: 'recta', boca: 'neutra' },
  },
  goblin: {
    url: 'modelos/goblin.glb',
    hombroX: 2.928,
    caderaX: 1.68,
    variantes: { pelo: 'mohawk', nariz: 'respingona', boca: 'carnosa' },
  },
  esqueleto: {
    url: 'modelos/esqueleto.glb',
    hombroX: 3.408,
    caderaX: 1.68,
    variantes: { pelo: 'calvo', nariz: 'recta', boca: 'fina' },
  },
  orco: {
    url: 'modelos/orco.glb',
    hombroX: 4.848,
    caderaX: 2.07,
    variantes: { pelo: 'coleta', nariz: 'ancha', boca: 'carnosa' },
  },
  minotauro: {
    url: 'modelos/minotauro.glb',
    hombroX: 5.232,
    caderaX: 2.16,
    variantes: { pelo: 'calvo', nariz: 'ancha', boca: 'carnosa' },
  },
  balrog: {
    url: 'modelos/balrog.glb',
    hombroX: 5.376,
    caderaX: 2.1,
    variantes: { pelo: 'calvo', nariz: 'ancha', boca: 'carnosa' },
  },
};


// ---------------------------------------------------------------- items
//
// Un item no es "de guerrero" ni "de mago": es una pieza con RANURA y
// MATERIAL. Cualquier cuerpo puede llevarla — un guerrero con capirote, un
// mago con casco de acero. Cada item es un GLB suelto que se monta encima del
// cuerpo del mismo género (la forja los ajusta a cada silueta).

export interface ItemEquipo {
  nombre: string;
  ranura: RanuraEquipo;
  /** de qué está hecho. El color y el desgaste salen de aquí, no de la clase. */
  material: 'acero' | 'hierro' | 'oro' | 'cuero' | 'tela' | 'madera';
}

export const ITEMS: Record<string, ItemEquipo> = {
  casco_acero: { nombre: 'Casco de acero', ranura: 'cabeza', material: 'acero' },
  capirote_tela: { nombre: 'Capirote de tela', ranura: 'cabeza', material: 'tela' },
  capucha_cuero: { nombre: 'Capucha de cuero', ranura: 'cabeza', material: 'cuero' },
  gorjal_acero: { nombre: 'Gorjal de acero', ranura: 'cuello', material: 'acero' },
  peto_acero: { nombre: 'Peto de acero', ranura: 'torso', material: 'acero' },
  tunica_tela: { nombre: 'Túnica de tela', ranura: 'torso', material: 'tela' },
  gambeson_tela: { nombre: 'Gambesón de tela', ranura: 'torso', material: 'tela' },
  espaldar_acero: { nombre: 'Escudo a la espalda', ranura: 'espalda', material: 'acero' },
  mochila_cuero: { nombre: 'Mochila de cuero', ranura: 'espalda', material: 'cuero' },
  hombreras_acero: { nombre: 'Hombreras de acero', ranura: 'hombros', material: 'acero' },
  brazales_acero: { nombre: 'Brazales de acero', ranura: 'brazos', material: 'acero' },
  guanteletes_acero: { nombre: 'Guanteletes de acero', ranura: 'manos', material: 'acero' },
  cinturon_cuero: { nombre: 'Cinturón de cuero', ranura: 'cintura', material: 'cuero' },
  vaina_cuero: { nombre: 'Vaina de cuero', ranura: 'cadera', material: 'cuero' },
  quijotes_acero: { nombre: 'Quijotes de acero', ranura: 'muslo', material: 'acero' },
  rodilleras_acero: { nombre: 'Rodilleras de acero', ranura: 'rodilla', material: 'acero' },
  grebas_acero: { nombre: 'Grebas de acero', ranura: 'espinilla', material: 'acero' },
  botas_cuero: { nombre: 'Botas de cuero', ranura: 'pies', material: 'cuero' },
  espada_acero: { nombre: 'Espada de acero', ranura: 'arma', material: 'acero' },
  falchion_acero: { nombre: 'Falchion de acero', ranura: 'arma', material: 'acero' },
  baston_madera: { nombre: 'Bastón de madera', ranura: 'arma', material: 'madera' },
  arco_madera: { nombre: 'Arco de madera', ranura: 'arma', material: 'madera' },
  carcaj_cuero: { nombre: 'Carcaj de cuero', ranura: 'espalda', material: 'cuero' },
  escudo_acero: { nombre: 'Escudo de acero', ranura: 'escudo', material: 'acero' },
};



/**
 * Items que lleva puesta una apariencia, sin importar el orden.
 * Un avatar guardado antes de los items no trae `equipo3d`: se le pone el juego
 * de acero de siempre para que no aparezca desnudo.
 */
export function itemsDeApariencia(
  a?: { equipo3d?: Partial<Record<RanuraEquipo, string | null>> } | null,
  clase?: string,
): string[] {
  // Sin equipo propio, el de la clase: un mago no sale con la armadura del
  // guerrero. El género no interviene: mismas piezas, distinto cuerpo.
  const puesto = a?.equipo3d ?? (clase ? EQUIPO_POR_CLASE[clase] : undefined) ?? EQUIPO_INICIAL;
  return Object.values(puesto).filter((id): id is string => !!id && id in ITEMS).sort();
}

/** URL del GLB de un item: la forja los genera ajustados a cada género. */
export function urlItem(id: string, genero?: string | null): string {
  return `modelos/items/${genero === 'f' ? 'f' : 'm'}/${id}.glb`;
}

/** Clave del prototipo: cuerpo + género + items. */
export function claveProto(clase: string, genero: string | null | undefined, items: string[]): string {
  return `${claveModelo(clase, genero)}|${[...items].sort().join(',')}`;
}

/** Clave del modelo a usar: la clase, o `clase_f` si el avatar es femenino y hay modelo. */
export function claveModelo(clase: string, genero?: string | null): string {
  if (!genero) return clase;
  const conGenero = `${clase}_${genero}`;
  return Object.prototype.hasOwnProperty.call(MODELOS, conGenero) ? conGenero : clase;
}

/** ¿Hay altura declarada para esta clase? Si no, se queda en sprite. */
export function altoDeClase(clase: string): number | null {
  return Object.prototype.hasOwnProperty.call(ALTO_POR_CLASE, clase) ? ALTO_POR_CLASE[clase] : null;
}

/**
 * Traduce el estado de la entidad al del rig. El juego ya usa los mismos
 * nombres, pero aquí se blindan los casos raros: muerto manda sobre todo.
 */
export function estadoDeEntidad(entidad: IEntidadRPG): EstadoPersonaje {
  if (!entidad.estaVivo) return 'fallen';
  const estado = String(entidad.estadoActual ?? '').toLowerCase();
  if (estado === 'attacking' || estado === 'defending' || estado === 'walking') return estado;
  if (entidad.estaCaminando) return 'walking';
  return 'idle';
}

/** Nombre del nodo del GLB → grupo del rig. `null` = no se dibuja. */
export function grupoDeNodo(nombre: string, variantes?: EsqueletoClase['variantes']): GrupoRig | null {
  if (nombre === 'peto') return 'petoT';
  // El lado va como token suelto: `bota_l_suela`, `hombrera_r_lame1`, `brazal_l`.
  const lado = (n: string): 'L' | 'R' => (n.split('_').includes('l') ? 'L' : 'R');
  if (nombre === 'gorjal') return 'casco';
  if (nombre === 'faldar') return 'petoT';
  if (nombre.startsWith('hombrera_')) return 'homT';
  if (nombre.startsWith('rerebrazal_')) return lado(nombre) === 'L' ? 'homAL' : 'homAR';
  if (nombre.startsWith('guantelete_')) return lado(nombre) === 'L' ? 'guantL' : 'guantR';
  if (nombre.startsWith('brazal_') || nombre.startsWith('codal_')) return lado(nombre) === 'L' ? 'bracL' : 'bracR';
  if (nombre.startsWith('quijote_') || nombre.startsWith('faldon_')
      || nombre.startsWith('escarcela_')) return lado(nombre) === 'L' ? 'faldL' : 'faldR';
  if (nombre.startsWith('greba_') || nombre.startsWith('rodillera_')) return lado(nombre) === 'L' ? 'grebL' : 'grebR';
  if (nombre.startsWith('bota_')) return lado(nombre) === 'L' ? 'botL' : 'botR';
  if (nombre.startsWith('mochila')) return 'mochila';
  if (nombre.startsWith('casco_')) return 'casco';
  // Items de tela y cuero: sin estas líneas el rig los descarta en silencio y
  // la pieza no llega a dibujarse (el personaje salía sin capirote ni túnica).
  if (nombre.startsWith('capirote') || nombre.startsWith('capucha')) return 'casco';
  if (nombre.startsWith('tunica')) return 'torso';
  // Gambesón (tela, ranura torso) y falchion (acero, ranura arma): sin estas
  // dos líneas el rig los descarta en silencio y el item no se dibuja.
  if (nombre.startsWith('gambeson')) return 'torso';
  if (nombre.startsWith('falchion')) return 'armaR';
  if (nombre.startsWith('cinturon')) return 'torso';
  if (nombre.startsWith('baston') || nombre.startsWith('arco')) return 'armaR';
  if (nombre.startsWith('carcaj')) return 'mochila';
  if (nombre.startsWith('espalda')) return 'espalda';
  if (nombre.startsWith('escudo')) return 'escL';
  if (nombre.startsWith('arma_') || nombre.startsWith('sword_')) return 'armaR';
  if (nombre === 'vaina' || nombre.startsWith('vaina_')) return 'vaina';

  if (nombre.startsWith('pelo_')) {
    // su propio grupo: con el casco puesto no puede asomar por la cúpula
    return !variantes || nombre.startsWith(`pelo_${variantes.pelo}__`) ? 'pelo' : null;
  }
  if (nombre.startsWith('nariz_')) {
    return !variantes || nombre === `nariz_${variantes.nariz}` ? 'cuello' : null;
  }
  if (nombre.startsWith('boca_')) {
    return !variantes || nombre === `boca_${variantes.boca}` ? 'cuello' : null;
  }

  if (nombre === 'torso' || nombre.startsWith('costilla_') || nombre === 'columna'
    || nombre === 'cola' || nombre === 'borla' || nombre.startsWith('ala_')) return 'torso';

  if (nombre === 'cuello' || nombre === 'craneo' || nombre.startsWith('oreja_')
    || nombre.startsWith('ojo_') || nombre.startsWith('iris_') || nombre.startsWith('pupila_') || nombre.startsWith('labio_') || nombre.startsWith('brillo_') || nombre.startsWith('ceja_')
    || nombre === 'nariz' || nombre === 'boca' || nombre === 'hocico' || nombre === 'pelo'
    || nombre.startsWith('colmillo_') || nombre.startsWith('cuerno_')) return 'cuello';

  if (nombre === 'thigh_l') return 'cadL';
  if (nombre === 'thigh_r') return 'cadR';
  if (nombre === 'shin_l') return 'rodL';
  if (nombre === 'shin_r') return 'rodR';
  if (nombre === 'foot_l' || nombre === 'pezuna_l') return 'tobL';
  if (nombre === 'foot_r' || nombre === 'pezuna_r') return 'tobR';
  if (nombre === 'uparm_l') return 'homL';
  if (nombre === 'uparm_r') return 'homR';
  if (nombre === 'forearm_l') return 'codL';
  if (nombre === 'forearm_r') return 'codR';
  if (nombre === 'hand_l' || nombre === 'pulgar_l') return 'munL';
  if (nombre === 'hand_r' || nombre === 'pulgar_r') return 'munR';

  // Rótulas: la esfera va con el hueso PADRE para que tape la cuña del hijo.
  // la pieza que une las dos caderas. El rig del juego NO tiene grupo 'pelvis'
  // (el banco sí): cuelga del torso hasta que se añada, o la pieza se
  // descarta en silencio y el cuerpo aparece partido por la cadera.
  if (nombre === 'pelvis') return 'pelvis';
  if (nombre === 'rotula_cuello' || nombre === 'rotula_cintura' || nombre.startsWith('rotula_cadera_')
    || nombre.startsWith('rotula_hombro_')) return 'torso';
  if (nombre.startsWith('rotula_rodilla_')) return nombre.endsWith('_l') ? 'cadL' : 'cadR';
  if (nombre.startsWith('rotula_tobillo_')) return nombre.endsWith('_l') ? 'rodL' : 'rodR';
  if (nombre.startsWith('rotula_codo_')) return nombre.endsWith('_l') ? 'homL' : 'homR';
  if (nombre.startsWith('rotula_muneca_')) return nombre.endsWith('_l') ? 'codL' : 'codR';
  return null;
}

/** Zonas del avatar que el juego deja pintar (`apariencia.zonas`). */
export type ZonaColor = 'piel' | 'pelo' | 'torso' | 'piernas';

/** Tramo de vértices de un grupo que pertenece a una zona pintable. */
interface RangoZona {
  desde: number;
  hasta: number;
  zona: ZonaColor | null;
}

interface Proto {
  /** Altura del modelo en unidades de forja (el GLB entra ×1000 desde metros). */
  altoMm: number;
  hombroMm: number;
  caderaMm: number;
  grupos: Partial<Record<GrupoRig, THREE.BufferGeometry>>;
  /** Qué vértices de cada grupo son piel, pelo, ropa o piernas. */
  zonas: Partial<Record<GrupoRig, RangoZona[]>>;
}

/**
 * Material del GLB → zona del avatar. El equipo (acero, cuero, oro) no se
 * pinta: es del modelo, no del jugador.
 */
export function zonaDeMaterial(nombre: string): ZonaColor | null {
  const n = nombre.toLowerCase();
  if (n.startsWith('piel') || n === 'skin') return 'piel';
  if (n.startsWith('pelo') || n.startsWith('hair')) return 'pelo';
  if (n.startsWith('tela') || n.startsWith('ropa')) return 'torso';
  if (n.startsWith('pierna') || n.startsWith('pantalon')) return 'piernas';
  return null;
}

/** Origen del pivote en mm: la X la pone el esqueleto, la Y la altura del grupo. */
export function pivoteDe(grupo: GrupoRig, proto: Pick<Proto, 'hombroMm' | 'caderaMm'>): [number, number, number] {
  // Unidades de forja: la geometría ya viene ×1000 desde metros, así que aquí
  // no se vuelve a escalar (si se hace, las piezas se van a 19.000 unidades).
  const y = (n: number): number => n;
  // Cada pieza se centra en SU articulación, no en la del padre: si el
  // antebrazo se centrase en el hombro, la mano quedaría a 4,2 unidades.
  switch (grupo) {
    // El torso pivota en la ESPINA (la línea de la cadera, 0,3 sobre ella), no
    // en el punto estrecho de la cintura: ahí es donde dobla una espalda. Con
    // el pivote en 16,9 el cuerpo giraba por encima de donde debía y el
    // dobladillo se estiraba en un pliegue que se leía como un corte.
    case 'pelvis': return [0, y(Z.cadera), 0];
    case 'torso': case 'petoT': case 'espalda': return [0, y(Z.espina), 0];
    case 'cuello': case 'casco': case 'pelo': return [0, y(Z.cuello), 0];
    case 'cadL': return [-proto.caderaMm, y(Z.cadera), 0];
    case 'rodL': return [-proto.caderaMm, y(Z.rodilla), 0];
    case 'tobL': return [-proto.caderaMm, y(Z.tobillo), 0];
    case 'cadR': return [proto.caderaMm, y(Z.cadera), 0];
    case 'rodR': return [proto.caderaMm, y(Z.rodilla), 0];
    case 'tobR': return [proto.caderaMm, y(Z.tobillo), 0];
    case 'homL': return [-proto.hombroMm, y(Z.hombro), 0];
    case 'codL': return [-proto.hombroMm, y(Z.codo), 0];
    case 'munL': case 'escL': return [-proto.hombroMm, y(Z.muneca), 0];
    case 'homR': return [proto.hombroMm, y(Z.hombro), 0];
    case 'codR': return [proto.hombroMm, y(Z.codo), 0];
    case 'munR': case 'armaR': return [proto.hombroMm, y(Z.muneca), 0];
    // la vaina cuelga de la cadera: si pivotase en el pecho, al inclinarse
    // hacia delante saldría volando
    case 'vaina': return [0, y(Z.cadera), 0];
    // Todas las demás piezas van MONTADAS en el nodo de un miembro, así que su
    // pivote es el de ese nodo. Sin caso caían en el `default` [0,0,0]: la
    // geometría no se recentraba y la pieza aparecía desplazada hacia arriba
    // justo la altura del padre — el pelo salía flotando sobre la coronilla.
    case 'homT': case 'mochila': return [0, y(Z.espina), 0];
    case 'faldL': return [-proto.caderaMm, y(Z.cadera), 0];
    case 'faldR': return [proto.caderaMm, y(Z.cadera), 0];
    case 'grebL': return [-proto.caderaMm, y(Z.rodilla), 0];
    case 'grebR': return [proto.caderaMm, y(Z.rodilla), 0];
    case 'botL': return [-proto.caderaMm, y(Z.tobillo), 0];
    case 'botR': return [proto.caderaMm, y(Z.tobillo), 0];
    case 'bracL': return [-proto.hombroMm, y(Z.codo), 0];
    case 'bracR': return [proto.hombroMm, y(Z.codo), 0];
    case 'homAL': return [-proto.hombroMm, y(Z.hombro), 0];
    case 'homAR': return [proto.hombroMm, y(Z.hombro), 0];
    case 'guantL': return [-proto.hombroMm, y(Z.muneca), 0];
    case 'guantR': return [proto.hombroMm, y(Z.muneca), 0];
    default: return [0, 0, 0];
  }
}

/** Fusiona el GLB en un puñado de mallas, cada una relativa a su pivote. */
export function fusionarModelo(raiz: THREE.Object3D, esq: EsqueletoClase): Proto {
  raiz.scale.setScalar(1000); // glTF exporta en metros, la forja trabaja en mm
  raiz.updateMatrixWorld(true);

  // Un mismo nodo se registra con su nombre y con el nombre saneado: hay que
  // fusionarlo una sola vez o la geometría se duplica.
  const porNombre = new Map<string, THREE.Mesh>();
  raiz.traverse((o) => {
    const malla = o as THREE.Mesh;
    if (!malla.isMesh) return;
    porNombre.set(o.name, malla);
    const limpio = o.name.replace(/_\d+$/, '');
    if (!porNombre.has(limpio)) porNombre.set(limpio, malla);
  });

  const caja = new THREE.Box3().setFromObject(raiz);
  const proto: Proto = {
    altoMm: caja.max.y,
    hombroMm: esq.hombroX,
    caderaMm: esq.caderaX,
    grupos: {},
    zonas: {},
  };

  const acumulado = new Map<GrupoRig, THREE.BufferGeometry[]>();
  const usadas = new Set<THREE.Mesh>();
  for (const [nombre, malla] of porNombre) {
    if (usadas.has(malla)) continue;
    const grupo = grupoDeNodo(nombre, esq.variantes);
    if (!grupo) continue;
    usadas.add(malla);
    const [px, py, pz] = pivoteDe(grupo, proto);
    const geo = malla.geometry.clone();
    geo.applyMatrix4(malla.matrixWorld);
    geo.translate(-px, -py, -pz);

    const material = malla.material as THREE.MeshStandardMaterial;
    const color = material.color ?? new THREE.Color(0.7, 0.6, 0.5);
    const n = geo.getAttribute('position').count;

    // `mergeGeometries` concatena en orden: el tramo de cada material se
    // calcula sobre esa misma cuenta, sin volver a mirar los vértices.
    const tramos = (proto.zonas[grupo] ??= []);
    const desde = tramos.length > 0 ? tramos[tramos.length - 1].hasta : 0;
    tramos.push({ desde, hasta: desde + n, zona: zonaDeMaterial(material.name) });
    const colores = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      colores[i * 3] = color.r;
      colores[i * 3 + 1] = color.g;
      colores[i * 3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colores, 3));
    geo.deleteAttribute('uv');
    if (!acumulado.has(grupo)) acumulado.set(grupo, []);
    acumulado.get(grupo)!.push(geo);
  }

  const { fusionar } = utilidades ?? { fusionar: null };
  if (!fusionar) throw new Error('utilidades de glTF sin cargar');
  for (const [grupo, lista] of acumulado) {
    const fusion = fusionar(lista, false);
    for (const geo of lista) geo.dispose();
    if (fusion) proto.grupos[grupo] = fusion;
  }
  return proto;
}

/** Colores del avatar, tal cual los guarda `apariencia.zonas`. */
export interface ZonasTinte {
  piel: string;
  pelo: string;
  torso: string;
  piernas: string;
}

/**
 * Copia el proto pintando las zonas del avatar. Se cachea por paleta: dos
 * jugadores con el mismo aspecto comparten geometría.
 */
export function tintar(proto: Proto, colores: ZonasTinte): Proto {
  const grupos: Partial<Record<GrupoRig, THREE.BufferGeometry>> = {};
  const cache = new Map<ZonaColor, THREE.Color>();
  for (const [clave, geo] of Object.entries(proto.grupos) as [GrupoRig, THREE.BufferGeometry][]) {
    const copia = geo.clone();
    const atributo = copia.getAttribute('color') as THREE.BufferAttribute | undefined;
    const tramos = proto.zonas[clave] ?? [];
    if (atributo && tramos.length > 0) {
      for (const tramo of tramos) {
        if (!tramo.zona) continue;
        let color = cache.get(tramo.zona);
        if (!color) {
          color = new THREE.Color(colores[tramo.zona]);
          cache.set(tramo.zona, color);
        }
        for (let i = tramo.desde; i < tramo.hasta; i++) atributo.setXYZ(i, color.r, color.g, color.b);
      }
      atributo.needsUpdate = true;
    }
    grupos[clave] = copia;
  }
  return { ...proto, grupos };
}

/** Una pose completa del esqueleto: ángulos en radianes y desplazamientos en unidades de forja. */
interface Pose {
  cadL: number; cadR: number; rodL: number; rodR: number; tobL: number; tobR: number;
  homLx: number; homLz: number; homRx: number; homRz: number;
  /**
   * Giro del ESCUDO alrededor del antebrazo (no del brazo). Va montado en la
   * cara externa del antebrazo, así que al llevarlo su cara mira al costado;
   * para cubrir el torso hay que girarlo 90° sobre el eje del antebrazo.
   * No vale meterlo en la pose del hombro: con Euler XYZ la componente y se
   * aplica entre x y z, y acaba girando también la dirección del brazo.
   */
  giroL?: number;
  /** Segundo eje del giro del escudo (plano vertical). Medido junto con giroL. */
  giroLz?: number;
  codL: number; codR: number;
  torsoX: number; torsoY: number; torsoZ: number;
  bob: number; sway: number; caida: number;
  /** Giro extra de la muñeca (la empuñadura), cuando se quiere a mano. */
  munR?: number;
  /** Inclinación propia de la cabeza; si falta, se compensa el pecho. */
  cuelloX?: number;
  /** Apertura lateral de cada pierna (abducción); 0 = recta hacia abajo. */
  cadLz?: number;
  cadRz?: number;
  /**
   * Ángulo del MUNDO que debe llevar la hoja (0 = hacia abajo, π = hacia arriba).
   * Si está, la muñeca se calcula para cumplirlo: la dirección de la hoja es
   * muñeca + hombro + codo, y el brazo cambia en cada pose.
   */
  hoja?: number;
}

/** Limita un valor a un rango. */
function acotar(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Celdas de suelo que recorre el pie plantado durante un apoyo (medido). */
const ZANCADA = 0.282;

/** Duración del giro del torbellino, igual que el efecto en el juego (800 ms). */
const DURACION_TORBELLINO = 0.8;

/** Giro de muñeca con el que se lleva el arma fuera del ataque. */
const MUNECA_ARMA = -2.19;

const POSE_QUIETA: Pose = {
  cadL: 0, cadR: 0, rodL: 0, rodR: 0, tobL: 0, tobR: 0,
  homLx: 0, homLz: 0.30, homRx: 0, homRz: -0.14,
  codL: -0.40, codR: -0.24,
  torsoX: 0, torsoY: 0, torsoZ: 0, bob: 0, sway: 0, caida: 0,
};

function mezclarPose(a: Pose, b: Pose, k: number): Pose {
  const m = (x: number, y: number): number => x + (y - x) * k;
  return {
    cadL: m(a.cadL, b.cadL), cadR: m(a.cadR, b.cadR),
    rodL: m(a.rodL, b.rodL), rodR: m(a.rodR, b.rodR),
    tobL: m(a.tobL, b.tobL), tobR: m(a.tobR, b.tobR),
    homLx: m(a.homLx, b.homLx), homLz: m(a.homLz, b.homLz),
    homRx: m(a.homRx, b.homRx), homRz: m(a.homRz, b.homRz),
    codL: m(a.codL, b.codL), codR: m(a.codR, b.codR),
    torsoX: m(a.torsoX, b.torsoX), torsoY: m(a.torsoY, b.torsoY),
    torsoZ: m(a.torsoZ, b.torsoZ),
    bob: m(a.bob, b.bob), sway: m(a.sway, b.sway), caida: m(a.caida, b.caida),
    giroL: m(a.giroL ?? 0, b.giroL ?? 0), giroLz: m(a.giroLz ?? 0, b.giroLz ?? 0),
    munR: m(a.munR ?? 0, b.munR ?? 0),
    hoja: b.hoja,
  };
}

const easeOutCubic = (x: number): number => 1 - Math.pow(1 - x, 3);
const easeInQuad = (x: number): number => x * x;

/** Un personaje articulado. Las geometrías son compartidas: el rig es barato. */
export class Rig {
  readonly raiz = new THREE.Group();
  estado: EstadoPersonaje = 'idle';
  private proto: Proto;
  private material: THREE.MeshLambertMaterial;
  private t = 0;
  private fase = 0;
  private atk = 0;
  private variante = 0;
  private tCaida = 0;
  /** Hundimiento al tumbarse, medido una vez (ver `medirHundido`). */
  private hundido: number | null = null;
  private ultima: { x: number; z: number } | null = null;
  private giroY = 0;
  /** Giro de 360° del torbellino: progreso 0..1 y ángulo extra sobre el rumbo. */
  private girando = false;
  private tGiro = 0;
  private giroExtra = 0;
  /** Velocidad real de la entidad en celdas por segundo (se mide, no se supone). */
  private velocidad = 0;
  private dt = 0;
  private pose: Pose = { ...POSE_QUIETA };
  /** Qué lleva encima: decide si ataca con filo o con el puño, y cómo se defiende. */
  private equipo = { arma: true, escudo: false };
  /** Piezas de cada pie y sus cajas locales, para saber dónde tocan el suelo. */
  private pies: { grupo: THREE.Object3D; malla: THREE.Mesh }[] = [];

  private arma: THREE.Group;
  private cuerpo: THREE.Group;
  private pelvis: THREE.Group;
  private torso: THREE.Group;
  private cuello: THREE.Group;
  private cadL: THREE.Group; private cadR: THREE.Group;
  private rodL: THREE.Group; private rodR: THREE.Group;
  private tobL: THREE.Group; private tobR: THREE.Group;
  private homL: THREE.Group; private homR: THREE.Group;
  private codL: THREE.Group; private codR: THREE.Group;
  private vainaG: THREE.Group; private espaldaG: THREE.Group; private escudoG: THREE.Group;
  private clavePorte = '';

  constructor(proto: Proto, altoCeldas: number) {
    this.proto = proto;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.raiz.scale.setScalar(altoCeldas / proto.altoMm);

    const mm = (v: number): number => v; // unidades de forja
    const grupo = (x: number, y: number, z: number, padre: THREE.Object3D): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      padre.add(g);
      return g;
    };
    const montar = (padre: THREE.Object3D, clave: GrupoRig): void => {
      const geo = proto.grupos[clave];
      if (!geo) return;
      const malla = new THREE.Mesh(geo, this.material);
      malla.castShadow = true;
      padre.add(malla);
    };

    // cuerpo mueve el muñeco entero (subida y balanceo); la pelvis sostiene
    // piernas y columna; del torso cuelgan brazos y cabeza. Así, cuando el
    // pecho gira o el cuerpo baja, los miembros van con él: nada se queda atrás.
    this.cuerpo = grupo(0, 0, 0, this.raiz);
    this.pelvis = grupo(0, mm(Z.cadera), 0, this.cuerpo);
    // LA MALLA DE LA PELVIS. Faltaba: el grupo existía (el tipo, el pivote y
    // grupoDeNodo estaban) pero aquí no se montaba nada, así que la geometría
    // 'pelvis' del GLB se quedaba en el proto sin dueño y el muñeco aparecía
    // partido por la cadera: entre el dobladillo del torso y los muslos había
    // un agujero. Medido en el arnés: 0 mallas en el grupo.
    montar(this.pelvis, 'pelvis');

    // El eje del tronco es la ESPINA (14,2), no la cintura estrecha (16,9): el
    // grupo se cuelga a la altura del pivote y sus hijos se miden desde ahí.
    // Mover UNA de las dos cosas (grupo o recentrado de pivoteDe) salta el
    // tronco 2,7 unidades: van en pareja.
    this.torso = grupo(0, -mm(Z.cadera - Z.espina), 0, this.pelvis);
    montar(this.torso, 'torso'); montar(this.torso, 'petoT');
    montar(this.torso, 'homT'); montar(this.torso, 'mochila');

    this.cuello = grupo(0, -mm(Z.espina - Z.cuello), 0, this.torso);
    montar(this.cuello, 'cuello'); montar(this.cuello, 'casco'); montar(this.cuello, 'pelo');

    this.espaldaG = grupo(0, 0, 0, this.torso);
    montar(this.espaldaG, 'espalda');

    this.vainaG = grupo(0, 0, 0, this.pelvis);
    montar(this.vainaG, 'vaina');

    this.cadL = grupo(-proto.caderaMm, 0, 0, this.pelvis);
    this.cadR = grupo(proto.caderaMm, 0, 0, this.pelvis);
    this.rodL = grupo(0, -mm(Z.cadera - Z.rodilla), 0, this.cadL);
    this.rodR = grupo(0, -mm(Z.cadera - Z.rodilla), 0, this.cadR);
    this.tobL = grupo(0, -mm(Z.rodilla - Z.tobillo), 0, this.rodL);
    this.tobR = grupo(0, -mm(Z.rodilla - Z.tobillo), 0, this.rodR);
    montar(this.cadL, 'cadL'); montar(this.cadR, 'cadR');
    montar(this.rodL, 'rodL'); montar(this.rodR, 'rodR');
    montar(this.tobL, 'tobL'); montar(this.tobR, 'tobR');
    // armadura de pierna: grupo propio, mismo hueso (se apaga por separado)
    montar(this.cadL, 'faldL'); montar(this.cadR, 'faldR');
    montar(this.rodL, 'grebL'); montar(this.rodR, 'grebR');
    montar(this.tobL, 'botL'); montar(this.tobR, 'botR');
    for (const g of [this.tobL, this.tobR]) {
      const malla = g.children.find((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh === true);
      if (malla) { malla.geometry.computeBoundingBox(); this.pies.push({ grupo: g, malla }); }
    }

    this.homL = grupo(-proto.hombroMm, -mm(Z.espina - Z.hombro), 0, this.torso);
    this.homR = grupo(proto.hombroMm, -mm(Z.espina - Z.hombro), 0, this.torso);
    this.codL = grupo(0, -mm(Z.hombro - Z.codo), 0, this.homL);
    this.codR = grupo(0, -mm(Z.hombro - Z.codo), 0, this.homR);
    montar(this.homL, 'homL'); montar(this.homR, 'homR');
    montar(this.codL, 'codL'); montar(this.codR, 'codR');
    montar(this.codL, 'bracL'); montar(this.codR, 'bracR');
    montar(this.homL, 'homAL'); montar(this.homR, 'homAR');
    const munL = grupo(0, -mm(Z.codo - Z.muneca), 0, this.codL);
    const munR = grupo(0, -mm(Z.codo - Z.muneca), 0, this.codR);
    montar(munL, 'munL');
    montar(munL, 'guantL'); montar(munR, 'guantR');
    // El escudo va en un grupo propio para poder girarlo alrededor del antebrazo
    // (el roll de la muñeca gira la cara del escudo del costado al frente sin
    // tocar la pose del brazo).
    this.escudoG = grupo(0, 0, 0, munL);
    montar(this.escudoG, 'escL');
    montar(munR, 'munR');
    // El arma cuelga del puño con su propio nodo: así se inclina hacia atrás y
    // la hoja no barre el suelo al andar (con 11,7 de hoja llegaba a -2,1).
    this.arma = grupo(0, 0, 0, munR);
    this.arma.rotation.x = 0.30;   // positiva = hoja hacia atrás
    montar(this.arma, 'armaR');
  }

  setEstado(estado: EstadoPersonaje): void {
    // El juego llama aquí en CADA fotograma: reiniciar el ataque sin comprobar
    // el cambio dejaba la animación clavada en el primer fotograma.
    if (estado === this.estado) return;
    const veniaDeCaido = this.estado === 'fallen';
    this.estado = estado;
    this.t = 0;
    this.atk = 0;
    this.tCaida = 0;
    if (estado === 'attacking') this.elegirVariante(this.equipo.arma ? 3 : 4);
    if (estado === 'defending') this.elegirVariante(2);
    if (veniaDeCaido && estado !== 'fallen') this.raiz.rotation.x = 0;
  }

  /** Mira hacia donde se mueve; si está quieto, mantiene la última orientación. */
  orientar(x: number, z: number): void {
    if (!this.ultima) { this.ultima = { x, z }; return; }
    const dx = x - this.ultima.x;
    const dz = z - this.ultima.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist > 1e-6) {
      this.giroY = Math.atan2(dx, dz);
      // Suavizado: el paso no debe latigar cuando el bucle va a saltos.
      const v = dist / Math.max(1e-3, this.dt);
      this.velocidad += (v - this.velocidad) * 0.35;
    } else {
      this.velocidad += (0 - this.velocidad) * 0.25;
    }
    this.ultima = { x, z };
    this.raiz.rotation.y = this.giroY + this.giroExtra;
  }

  /**
   * Torbellino: un golpe y un giro completo sobre el eje vertical. Se llama
   * cada fotograma mientras dura el efecto, así que arrancar es idempotente.
   */
  torbellino(): void {
    if (this.girando) return;
    this.girando = true;
    this.tGiro = 0;
    this.giroExtra = 0;
    // Reinicia el ataque aunque el personaje ya estuviera atacando: si no, el
    // golpe se queda en el último fotograma del anterior y no se ve el barrido.
    this.estado = 'attacking';
    this.t = 0;
    this.atk = 0;
    this.elegirVariante(this.equipo.arma ? 3 : 4);
  }

  /** Avanza la animación. Las poses se mezclan: nunca hay un salto seco. */
  update(dt: number): void {
    this.t += dt;
    this.dt = dt;
    const S = this.estado;
    // La cadencia sale de la zancada, no de un número elegido a ojo: el pie
    // plantado recorre ZANCADA celdas por apoyo (medido: 0,282), así que un
    // ciclo completo debe durar lo que el cuerpo tarda en cubrir dos apoyos.
    // Con esto el pie no patina a ninguna velocidad: es una identidad, no un ajuste.
    if (S === 'walking') this.fase += dt * acotar((Math.PI * this.velocidad) / ZANCADA, 3.2, 21.0);
    // El juego marca el ataque 500 ms: la animación debe caber en esa ventana.
    if (S === 'attacking') this.atk = Math.min(1, this.atk + dt / 0.55);
    if (S === 'fallen') this.tCaida = Math.min(1, this.tCaida + dt / 0.55);

    // La caída gira la raíz entera; el resto se mezcla como cualquier pose.
    if (S === 'fallen') {
      const a = easeOutCubic(this.tCaida);
      this.raiz.rotation.x = -Math.PI * 0.5 * a;
      if (this.hundido === null) this.hundido = this.medirHundido();
      this.raiz.position.y += this.hundido * a;
    } else {
      this.raiz.rotation.x += (0 - this.raiz.rotation.x) * Math.min(1, dt / 0.12);
    }

    // Torbellino: 360° en el mismo tiempo que dura el efecto (0,8 s).
    if (this.girando) {
      this.tGiro = Math.min(1, this.tGiro + dt / DURACION_TORBELLINO);
      const t = this.tGiro;
      this.giroExtra = Math.PI * 2 * (t * t * (3 - 2 * t)); // entra y sale suave
      if (this.tGiro >= 1) {
        this.girando = false;
        this.giroExtra = 0;   // 2π ≡ 0: no hay salto al terminar
      }
      this.raiz.rotation.y = this.giroY + this.giroExtra;
    }

    const objetivo = this.poseObjetivo();
    const k = Math.min(1, dt / 0.085);
    this.pose = mezclarPose(this.pose, objetivo, k);
    this.aplicarPose(this.pose);
    if (S !== 'fallen') this.apoyarEnSuelo();
  }

  /**
   * Sin IK el pie es rígido: al girar el tobillo la puntera se hunde hasta un
   * 4 % de la altura. Se mide el punto más bajo de los dos pies y se sube el
   * cuerpo lo justo para que el que apoya quede a ras de suelo.
   */
  private apoyarEnSuelo(): void {
    if (!this.pies.length) return;
    this.raiz.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let bajo = Infinity;
    for (const { grupo, malla } of this.pies) {
      const caja = malla.geometry.boundingBox;
      if (!caja) continue;
      for (let i = 0; i < 8; i++) {
        v.set(
          i & 1 ? caja.max.x : caja.min.x,
          i & 2 ? caja.max.y : caja.min.y,
          i & 4 ? caja.max.z : caja.min.z,
        );
        grupo.localToWorld(v);
        if (v.y < bajo) bajo = v.y;
      }
    }
    // `bajo` viene en unidades de mundo y `cuerpo` está escalado por la raíz.
    if (Number.isFinite(bajo)) this.cuerpo.position.y -= bajo / this.raiz.scale.y;
  }

  /**
   * Cuánto se hunde el cuerpo al tumbarse. Girar sobre el eje de los pies deja
   * media espalda por debajo del suelo (medido: 0,25 en un orco); hay que
   * subirlo eso mismo. Se mide UNA vez y se guarda: midiéndolo en cada
   * fotograma la corrección se realimentaba y el cadáver acababa flotando.
   */
  private medirHundido(): number {
    const antes = this.raiz.rotation.x;
    this.raiz.rotation.x = -Math.PI * 0.5;
    this.raiz.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let bajo = Infinity;
    this.cuerpo.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const geo = o.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const caja = geo.boundingBox;
      if (!caja) return;
      for (let i = 0; i < 8; i++) {
        v.set(
          i & 1 ? caja.max.x : caja.min.x,
          i & 2 ? caja.max.y : caja.min.y,
          i & 4 ? caja.max.z : caja.min.z,
        );
        o.localToWorld(v);
        if (v.y < bajo) bajo = v.y;
      }
    });
    this.raiz.rotation.x = antes;
    this.raiz.updateMatrixWorld(true);
    if (!Number.isFinite(bajo)) return 0;
    return Math.max(0, -bajo - this.raiz.position.y);
  }

  /** Pose que pide el estado actual, ya con su tiempo interno. */
  private poseObjetivo(): Pose {
    switch (this.estado) {
      case 'walking': return this.poseAndar();
      case 'attacking': return this.poseAtacar();
      case 'defending': return this.poseDefender();
      case 'fallen': return this.poseCaido();
      default: return this.poseQuieto();
    }
  }

  /**
   * Ciclo de andar: contacto, apoyo, empuje y vuelo. Cada pierna va media
   * fase por detrás de la otra, la rodilla flexiona en el vuelo, el pie rueda
   * de talón a puntera y el cuerpo sube dos veces por zancada.
   */
  private poseAndar(): Pose {
    const f = this.fase;
    const pierna = (theta: number): { cad: number; rod: number; tob: number } => {
      const cad = 0.44 * Math.sin(theta);
      // El vuelo es la mitad del ciclo en la que el pie va por el aire.
      // El vuelo es medio ciclo DESPUÉS del empuje: la pierna viaja de atrás
      // a delante. Con el desfase al revés flexiona durante el apoyo y el
      // paso se lee como si anduviera hacia atrás.
      const vuelo = Math.max(0, -Math.cos(theta));
      const rod = 0.10 + 1.05 * vuelo * vuelo;
      // Talón al contacto, puntera al despegar.
      // La puntera baja menos de lo que pide el pie anatomico: sin IK de
      // suelo, girar 30 grados sobre el tobillo hunde la punta 1,6 mm.
      const tob = -0.22 + 0.34 * Math.max(0, Math.sin(theta - 0.5));
      return { cad, rod, tob };
    };
    const izq = pierna(f);
    const der = pierna(f + Math.PI);
    const dosFases = Math.cos(2 * f);
    return {
      cadL: izq.cad, cadR: der.cad,
      rodL: izq.rod, rodR: der.rod,
      tobL: izq.tob, tobR: der.tob,
      // Brazos en contrafase con la pierna del mismo lado.
      homLx: -0.55 * Math.sin(f), homLz: -0.30,
      homRx: -0.32 + 0.16 * Math.sin(f), homRz: 0.26,
      codL: -0.34 - 0.30 * Math.max(0, Math.sin(f)),
      codR: -0.88 - 0.14 * Math.max(0, -Math.sin(f)),
      // Cadera y hombros giran al revés; el cuerpo sube en el apoyo.
      torsoX: 0.05, torsoY: -0.09 * Math.sin(f), torsoZ: 0.02 * dosFases,
      // Al abrirse las piernas el cuerpo baja: el pie de apoyo se queda en el suelo.
      // La hoja mantiene el mismo ángulo que en reposo mientras el brazo bracea.
      
      bob: -0.80 * Math.abs(Math.sin(f)),
      sway: 0.30 * Math.sin(f),
      caida: 0,
    };
  }

  /**
   * El ataque depende del arma y rota entre variantes: con filo, tajo vertical,
   * tajo lateral y estocada; sin nada, jab, cruzado, gancho y patada. La
   * variante se elige al EMPEZAR el golpe (ver `elegirVariante`), no cada
   * fotograma: si se eligiera por fotograma, la pose saltaría de un golpe a
   * otro a mitad de camino.
   */
  private poseAtacar(): Pose {
    const vs = this.equipo.arma
      ? [this.poseTajo, this.poseTajoLateral, this.poseEstocada]
      : [this.poseJab, this.posePunetazo, this.poseGancho, this.posePatada];
    return vs[this.variante % vs.length].call(this);
  }

  /** Nombre de la variante en curso, para el banco de pruebas. */
  nombreVariante(): string {
    const arma = this.equipo.arma ? ['tajo', 'lateral', 'estocada']
                                  : ['jab', 'cruzado', 'gancho', 'patada'];
    const def = this.equipo.escudo ? ['escudo', 'escudo-alto'] : ['guardia', 'esquiva'];
    if (this.estado === 'attacking') return arma[this.variante % arma.length];
    if (this.estado === 'defending') return def[this.variante % def.length];
    return this.estado;
  }

  /**
   * Elige variante distinta de la anterior: se sortea entre las n-1 restantes.
   * Es lo que hace que no salgan dos tajos seguidos y que la pelea no se lea
   * como el mismo golpe en bucle.
   */
  private elegirVariante(n: number): void {
    if (n < 2) { this.variante = 0; return; }
    const previa = this.variante % n;
    const otra = Math.floor(Math.random() * (n - 1));
    this.variante = otra >= previa ? otra + 1 : otra;
  }

  /**
   * Tajo: sube el arma por encima de la cabeza, golpea hacia delante y abajo y
   * acaba con el brazo EXTENDIDO, no colgando. Con el brazo colgando la hoja
   * termina dentro de la propia pierna.
   */
  private poseTajo(): Pose {
    const a = this.atk;
    // 0,00-0,30 carga · 0,30-0,44 golpe · 0,44-1 vuelta
    const arriba = easeOutCubic(Math.min(1, a / 0.30));
    const golpe = a > 0.30 ? easeInQuad(Math.min(1, (a - 0.30) / 0.14)) : 0;
    // el golpe se sostiene 0,44-0,52 para que el ojo vea la punta al frente;
    // la vuelta ocupa el resto y termina justo en a = 0,80
    const vuelve = a > 0.52 ? easeOutCubic(Math.min(1, (a - 0.52) / 0.28)) : 0;
    const peso = 1 - vuelve;                    // vuelve ENTERO al reposo
    const alza = arriba * (1 - golpe);           // mano arriba y abierta
    return {
      cadL: 0.10 * alza - 0.26 * golpe, cadR: -0.08 * alza + 0.16 * golpe,
      rodL: 0.14 * alza + 0.26 * golpe, rodR: 0.10 * alza,
      tobL: 0.04 * alza, tobR: 0.03 * alza,
      // El hombro sube POR FUERA (homRz positivo lo separa del cuerpo): la hoja
      // barre por el costado, no por delante del pecho ni por las piernas.
      homRx: (-2.10 * alza - 1.05 * golpe) * peso,
      // ...y al golpear CRUZA al otro lado: sin esto el tajo es un hachazo
      // vertical pegado al costado, que era lo que se veía como 'clavarse la espada'.
      homRz: (0.18 + 0.58 * alza - 0.62 * golpe) * peso,
      codR: (-1.75 * alza - 0.30 * golpe) * peso,
      homLx: (0.14 * alza - 0.24 * golpe) * peso, homLz: -0.34,
      codL: -0.90,
      // el pecho se abre al cargar y se cierra al golpear; la cadera, al revés
      torsoX: (-0.12 * alza + 0.26 * golpe) * peso,
      torsoY: (-0.26 * alza + 0.52 * golpe) * peso,
      torsoZ: 0.05 * golpe,
      bob: -0.20 * golpe, sway: -0.14 * golpe, caida: 0,
      // La muñeca SNAP en el golpe: medido, con munR = -0,60 la punta queda a la
      // altura de la mano y 0,30 delante = hoja horizontal apuntando al frente.
      // Eso es lo que busca un tajo: terminar con el filo delante, no colgando.
      munR: 0.16 - 0.76 * golpe * peso,
    };
  }


  /** Puñetazo: jab recto con la derecha, la izquierda guarda la cara. */
  /**
   * Tajo lateral: la hoja viaja en horizontal, de fuera adentro, a la altura
   * del pecho. El hombro barre de 1,45 a -1,05 y el pecho gira con él; si el
   * pecho no gira, el brazo se queda sin recorrido y el golpe no llega.
   */
  private poseTajoLateral(): Pose {
    const a = this.atk;
    const carga = easeOutCubic(Math.min(1, a / 0.26));
    const golpe = a > 0.26 ? easeInQuad(Math.min(1, (a - 0.26) / 0.14)) : 0;
    const vuelve = a > 0.50 ? easeOutCubic(Math.min(1, (a - 0.50) / 0.30)) : 0;
    const peso = 1 - vuelve;
    const atras = carga * (1 - golpe);
    return {
      cadL: 0.10 * atras - 0.18 * golpe, cadR: -0.08 * atras + 0.14 * golpe,
      rodL: 0.14 * atras + 0.20 * golpe, rodR: 0.10 * atras,
      tobL: 0.04 * atras, tobR: 0.03 * atras,
      homRx: (-1.10 * atras - 1.25 * golpe) * peso,
      homRz: (1.45 * atras - 1.05 * golpe) * peso,
      codR: (-1.05 * atras - 0.25 * golpe) * peso,
      homLx: (0.20 * atras - 0.30 * golpe) * peso, homLz: -0.30,
      codL: -0.70,
      torsoX: (-0.06 * atras + 0.10 * golpe) * peso,
      torsoY: (-0.40 * atras + 0.62 * golpe) * peso,
      torsoZ: 0.05 * golpe,
      bob: -0.14 * golpe, sway: -0.10 * golpe, caida: 0,
      munR: 0.20 * atras - 0.45 * golpe,
    };
  }

  /**
   * Estocada: la hoja sale en línea con el brazo y la pierna izquierda
   * adelanta. El codo pasa de doblado a extendido y la muñeca pone el filo
   * al frente, que es el gesto que hace que se lea como punta y no como tajo.
   */
  private poseEstocada(): Pose {
    const a = this.atk;
    const carga = easeOutCubic(Math.min(1, a / 0.30));
    const golpe = a > 0.30 ? easeInQuad(Math.min(1, (a - 0.30) / 0.12)) : 0;
    const vuelve = a > 0.50 ? easeOutCubic(Math.min(1, (a - 0.50) / 0.30)) : 0;
    const peso = 1 - vuelve;
    const atras = carga * (1 - golpe);
    return {
      cadL: -0.55 * golpe - 0.10 * atras, cadR: 0.28 * golpe,
      rodL: 0.10 * atras + 0.34 * golpe, rodR: 0.18 * golpe,
      tobL: 0.10 * golpe, tobR: 0.16 * golpe,
      homRx: (-0.55 * atras - 1.55 * golpe) * peso,
      homRz: (0.10 + 0.10 * atras) * peso,
      codR: -1.85 * atras * peso,
      homLx: (0.30 * atras - 0.40 * golpe) * peso, homLz: -0.45,
      codL: -1.30 + 0.30 * golpe,
      torsoX: (-0.10 * atras + 0.22 * golpe) * peso,
      torsoY: (-0.25 * atras + 0.30 * golpe) * peso,
      torsoZ: 0,
      bob: -0.10 * golpe, sway: 0, caida: 0,
      munR: 0.20 - 0.80 * golpe,   // medido: en el brazo extendido la hoja necesita -0,60
    };
  }

  /** Jab: la izquierda sale recta y rapidísima; la derecha no se mueve de la cara. */
  private poseJab(): Pose {
    const a = this.atk;
    const carga = easeOutCubic(Math.min(1, a / 0.16));
    const golpe = a > 0.16 ? easeInQuad(Math.min(1, (a - 0.16) / 0.12)) : 0;
    const vuelve = a > 0.42 ? easeOutCubic(Math.min(1, (a - 0.42) / 0.36)) : 0;
    const peso = 1 - vuelve;
    const atras = carga * (1 - golpe);
    return {
      cadL: 0.06 * carga - 0.16 * golpe, cadR: -0.05 * carga + 0.10 * golpe,
      rodL: 0.14 * carga + 0.14 * golpe, rodR: 0.12 * carga,
      tobL: 0.04 * carga, tobR: 0.04 * carga,
      homLx: (-1.10 * atras - 1.60 * golpe) * peso, homLz: -0.30,
      codL: -1.95 * atras * peso,
      homRx: (-0.75 - 0.10 * golpe) * peso, homRz: 0.30,
      codR: -2.10 * peso,
      torsoX: (0.05 * carga + 0.10 * golpe) * peso,
      torsoY: (0.20 * atras - 0.30 * golpe) * peso,
      torsoZ: 0.03 * golpe,
      bob: -0.10 * golpe, sway: 0.04 * golpe, caida: 0, munR: 0.20,
    };
  }

  /** Gancho: el codo a la altura del hombro y el puño entra de fuera adentro. */
  private poseGancho(): Pose {
    const a = this.atk;
    const carga = easeOutCubic(Math.min(1, a / 0.22));
    const golpe = a > 0.22 ? easeInQuad(Math.min(1, (a - 0.22) / 0.14)) : 0;
    const vuelve = a > 0.46 ? easeOutCubic(Math.min(1, (a - 0.46) / 0.34)) : 0;
    const peso = 1 - vuelve;
    const atras = carga * (1 - golpe);
    return {
      cadL: 0.08 * carga - 0.10 * golpe, cadR: -0.08 * carga + 0.16 * golpe,
      rodL: 0.16 * carga + 0.10 * golpe, rodR: 0.14 * carga,
      tobL: 0.05 * carga, tobR: 0.06 * carga,
      homLx: (-0.90 * atras - 1.05 * golpe) * peso,
      homLz: (-1.05 * atras - 0.25 * golpe) * peso,
      codL: -1.45 * peso,
      homRx: (-0.80 - 0.10 * golpe) * peso, homRz: 0.28,
      codR: -2.05 * peso,
      torsoX: (0.06 * carga + 0.06 * golpe) * peso,
      torsoY: (0.30 * atras - 0.55 * golpe) * peso,
      torsoZ: 0.05 * golpe,
      bob: -0.12 * golpe, sway: 0.05 * golpe, caida: 0, munR: 0.25,
    };
  }

  /**
   * Patada frontal derecha: la rodilla sube doblada y luego la pierna se
   * extiende. El tronco se echa atrás para no caerse y los brazos se abren.
   * El apoyo (la izquierda) se dobla: sin eso la patada parece un salto.
   */
  private posePatada(): Pose {
    const a = this.atk;
    const carga = easeOutCubic(Math.min(1, a / 0.26));
    const golpe = a > 0.26 ? easeInQuad(Math.min(1, (a - 0.26) / 0.14)) : 0;
    const vuelve = a > 0.52 ? easeOutCubic(Math.min(1, (a - 0.52) / 0.30)) : 0;
    const peso = 1 - vuelve;
    const sube = Math.min(1, carga + 0.6 * golpe) * peso;
    return {
      cadL: 0.10 * sube, rodL: 0.30 * sube, tobL: 0.10 * sube,
      cadR: -1.40 * sube, rodR: 1.15 * sube * (1 - 1.00 * golpe), tobR: -0.20 * golpe,
      homRx: 0.30 * sube, homRz: (0.45 + 0.40 * sube) * peso, codR: -0.75 * peso,
      homLx: (-0.95 * sube) * peso, homLz: -0.75 * peso, codL: -0.90 * peso,
      torsoX: -0.30 * sube * peso, torsoY: 0.10 * sube * peso, torsoZ: 0,
      bob: -0.05 * sube, sway: -0.06 * sube, caida: 0, hoja: -0.05,
    };
  }

  private posePunetazo(): Pose {
    const a = this.atk;
    const carga = easeOutCubic(Math.min(1, a / 0.22));
    const golpe = a > 0.22 ? easeInQuad(Math.min(1, (a - 0.22) / 0.14)) : 0;
    const vuelve = a > 0.48 ? easeOutCubic(Math.min(1, (a - 0.48) / 0.40)) : 0;
    const peso = 1 - 0.5 * vuelve;
    const atras = carga * (1 - golpe);
    return {
      cadL: 0.10 * carga - 0.26 * golpe, cadR: -0.10 * carga + 0.16 * golpe,
      rodL: 0.18 * carga + 0.22 * golpe, rodR: 0.12 * carga,
      tobL: 0.04 * carga, tobR: 0.04 * carga,
      homRx: (-0.95 * atras - 1.55 * golpe) * peso,
      homRz: (0.20 - 0.26 * golpe) * peso,
      // del codo doblado (-2,0) al extendido (0), no más allá: el codo no
      // dobla hacia atrás
      codR: (-2.00 * carga + 2.00 * golpe) * peso,
      homLx: (-0.55 * carga - 0.25 * golpe) * peso, homLz: -0.40,
      codL: -1.95 * carga - 0.30,
      torsoX: (0.10 * carga + 0.16 * golpe) * peso,
      torsoY: (0.26 * atras - 0.44 * golpe) * peso,
      torsoZ: 0.04 * golpe,
      bob: -0.18 * golpe, sway: -0.14 * golpe, caida: 0,
    };
  }

  /**
   * Defensa: con escudo, al costado o en alto; sin escudo, guardia de
   * antebrazos o esquiva echándose atrás.
   */
  private poseDefender(): Pose {
    const vs = this.equipo.escudo
      ? [this.poseBloqueoEscudo, this.poseBloqueoAlto]
      : [this.poseGuardiaBrazos, this.poseEsquiva];
    return vs[this.variante % vs.length].call(this);
  }

  /** Escudo al frente, el arma atrás lista para contestar. */
  private poseBloqueoEscudo(): Pose {
    const r = Math.sin(this.t * 1.5);
    return {
      cadL: 0.22, cadR: -0.14, rodL: 0.34, rodR: 0.14, tobL: 0.12, tobR: 0.04,
      // El escudo cubre el torso DE FRENTE: el brazo va delante del pecho y el
      // escudo gira sobre el antebrazo (giroL/giroLz) para sacar su cara del
      // costado al frente. Los dos angulos estan MEDIDOS por busqueda sobre esta
      // pose: con ellos la normal queda en (0,00 0,05 1,00) -al frente- y el
      // centro a 0,04 del eje del cuerpo, con el disco cubriendo de la cadera a
      // la clavicula. Si se toca la pose del brazo hay que volver a medirlos.
      homLx: -1.10 - 0.03 * r, homLz: 0.55, giroL: 5.32, giroLz: 0.76,
      homRx: -0.35, homRz: 0.26,
      codL: -1.45, codR: -0.90,
      torsoX: 0.14, torsoY: -0.20, torsoZ: 0.02 * r,
      bob: -0.45 + 0.02 * r, sway: -0.12, caida: 0, hoja: -0.05,
    };
  }

  /** Escudo en alto: bloquea el golpe que baja, con el brazo casi recto. */
  private poseBloqueoAlto(): Pose {
    const r = Math.sin(this.t * 1.5);
    return {
      cadL: 0.18, cadR: -0.10, rodL: 0.30, rodR: 0.16, tobL: 0.10, tobR: 0.05,
      // medido igual que la de costado: cara al frente y centro a 0,07 del eje
      homLx: -2.15 - 0.03 * r, homLz: 0.45, giroL: -1.18, giroLz: 0.44,
      codL: -0.55,
      homRx: -0.40, homRz: 0.30, codR: -0.95,
      torsoX: 0.10, torsoY: -0.16, torsoZ: 0.02 * r,
      bob: -0.40 + 0.02 * r, sway: -0.10, caida: 0, hoja: -0.05,
    };
  }

  /** Esquiva: se echa atrás y saca la cadera de la línea del golpe. */
  private poseEsquiva(): Pose {
    const r = Math.sin(this.t * 1.8);
    return {
      cadL: 0.34, cadR: -0.22, rodL: 0.42, rodR: 0.26, tobL: 0.16, tobR: 0.10,
      homLx: -0.55, homLz: -0.45, codL: -1.85,
      homRx: -0.45, homRz: 0.35, codR: -1.95,
      torsoX: -0.30 + 0.02 * r, torsoY: -0.12, torsoZ: 0.10,
      bob: -0.55, sway: -0.16, caida: 0, hoja: -0.05,
    };
  }
  /** Sin escudo: los dos antebrazos delante de la cara, codos cerrados. */
  private poseGuardiaBrazos(): Pose {
    const r = Math.sin(this.t * 1.7);
    return {
      cadL: 0.20, cadR: -0.12, rodL: 0.36, rodR: 0.22, tobL: 0.12, tobR: 0.06,
      homLx: -1.20 - 0.03 * r, homLz: -0.34,
      homRx: -1.05 - 0.03 * r, homRz: 0.30,
      codL: -2.05, codR: -2.05,
      torsoX: 0.18, torsoY: -0.06, torsoZ: 0.02 * r,
      bob: -0.60 + 0.02 * r, sway: -0.06, caida: 0, hoja: -0.05,
    };
  }

  /** Quieto: respiración y un balanceo mínimo, para que no parezca una estatua. */
  private poseQuieto(): Pose {
    const respira = Math.sin(this.t * 1.9);
    return {
      cadL: 0.04, cadR: -0.03, rodL: 0.06, rodR: 0.04, tobL: 0, tobR: 0,
      homLx: 0.04 * respira, homLz: -0.30,
      // El brazo cuelga y la espada va atrás, inclinada: con el codo doblado
      // hasta delante de la barriga y la hoja recta hacia abajo, el tipo
      // parecía llevar un paraguas.
      homRx: -0.06 + 0.03 * respira, homRz: 0.16,
      codL: -0.42, codR: -0.55,
      torsoX: 0.02 * respira, torsoY: 0.02 * Math.sin(this.t * 0.7), torsoZ: 0,
      bob: 0.05 * respira, sway: 0.02 * respira, caida: 0, 
    };
  }

  /** Tendido: brazos abiertos y piernas sueltas. */
  private poseCaido(): Pose {
    return {
      cadL: 0.16, cadR: -0.12, rodL: 0.30, rodR: 0.16, tobL: 0.10, tobR: 0.06,
      homLx: 0.20, homLz: -1.00, homRx: 0.20, homRz: 1.00,
      codL: -0.45, codR: -0.45,
      torsoX: 0, torsoY: 0, torsoZ: 0, bob: 0, sway: 0, caida: 0,
    };
  }

  private aplicarPose(p: Pose): void {
    this.cadL.rotation.set(p.cadL, 0, p.cadLz ?? 0);
    this.cadR.rotation.set(p.cadR, 0, p.cadRz ?? 0);
    // La rodilla dobla hacia atrás: en este modelo eso es rotación POSITIVA.
    // Con el signo al revés la pantorrilla se iba hacia delante (hiperextensión).
    this.rodL.rotation.x = p.rodL;
    this.rodR.rotation.x = p.rodR;
    this.tobL.rotation.x = p.tobL;
    this.tobR.rotation.x = p.tobR;
    this.homL.rotation.set(p.homLx, 0, p.homLz);
    this.homR.rotation.set(p.homRx, 0, p.homRz);
    if (this.escudoG) this.escudoG.rotation.set(0, p.giroL ?? 0, p.giroLz ?? 0);
    this.codL.rotation.x = p.codL;
    this.codR.rotation.x = p.codR;
    // Muñeca: si la pose fija un ángulo de hoja en el mundo, se despeja el giro
    // (hoja = muñeca + hombro + codo). Si no, se usa el que venga.
    this.actualizarPorte();
    this.arma.rotation.x = p.hoja !== undefined
      ? p.hoja - (p.homRx + p.codR)
      : 0.30 + (p.munR ?? MUNECA_ARMA);
    this.torso.rotation.set(p.torsoX, p.torsoY, p.torsoZ);
    // La cabeza se queda quieta mientras el pecho se inclina: sin esto, cada
    // paso hace cabecear al muñeco como un muñeco de resorte.
    this.cuello.rotation.x = p.cuelloX ?? -p.torsoX * 0.55;
    // La cadera gira al revés que el pecho: es lo que hace natural el braceo.
    this.pelvis.rotation.y = -p.torsoY;
    // Subida y balanceo mueven el muñeco entero, no solo el tronco.
    this.cuerpo.position.y = p.bob;
    this.cuerpo.position.x = p.sway;
  }

  /**
   * Qué se ve y qué no, según estado y equipo. Una sola fuente de verdad:
   *
   *   pelear   -> espada en la mano y escudo en el brazo; vaina y espalda, nada
   *   el resto -> espada ENVAINADA y escudo A LA ESPALDA
   *
   * Se recalcula solo cuando cambia algo (estado o equipo), no por fotograma:
   * ocultar la espada sin más haría que apareciese de la nada al atacar, y
   * llevarla siempre en la mano es lo que la convertía en un paraguas.
   */
  private actualizarPorte(): void {
    const clave = `${this.estado}|${this.equipo.arma}|${this.equipo.escudo}`;
    if (clave === this.clavePorte) return;
    this.clavePorte = clave;
    const peleando = this.estado === 'attacking' || this.estado === 'defending';
    this.arma.visible = this.equipo.arma && peleando;
    if (this.vainaG) this.vainaG.visible = this.equipo.arma && !peleando;
    if (this.espaldaG) this.espaldaG.visible = this.equipo.escudo && !peleando;
    // el escudo del brazo lo enciende aplicarEquipo; aquí solo se apaga fuera
    // del combate
    const geo = this.proto.grupos['escL'];
    if (geo) this.raiz.traverse((o) => {
      const malla = o as THREE.Mesh;
      if (malla.isMesh && malla.geometry === geo) malla.visible = this.equipo.escudo && peleando;
    });
  }

  /** Enciende o apaga el equipo por piezas. */
  aplicarEquipo(equipo: {
    casco: boolean; peto: boolean; escudo: boolean; arma: boolean;
    /** Sin indicarlo, la armadura del cuerpo va con el peto: son un juego. */
    hombros?: boolean; brazos?: boolean; faldon?: boolean; piernas?: boolean; mochila?: boolean;
  }): void {
    const deCuerpo = equipo.peto;
    const visibilidad: Array<[GrupoRig, boolean]> = [
      ['casco', equipo.casco], ['petoT', equipo.peto], ['pelo', !equipo.casco],
      ['escL', equipo.escudo], ['armaR', equipo.arma],
      ['homT', equipo.hombros ?? deCuerpo],
      ['bracL', equipo.brazos ?? deCuerpo], ['bracR', equipo.brazos ?? deCuerpo],
      ['homAL', equipo.brazos ?? deCuerpo], ['homAR', equipo.brazos ?? deCuerpo],
      ['guantL', equipo.brazos ?? deCuerpo], ['guantR', equipo.brazos ?? deCuerpo],
      ['faldL', equipo.faldon ?? deCuerpo], ['faldR', equipo.faldon ?? deCuerpo],
      ['grebL', equipo.piernas ?? deCuerpo], ['grebR', equipo.piernas ?? deCuerpo],
      ['botL', equipo.piernas ?? deCuerpo], ['botR', equipo.piernas ?? deCuerpo],
      ['mochila', equipo.mochila ?? false],
    ];
    // La pose depende del equipo, no solo la visibilidad: puño o filo, escudo
    // o antebrazos.
    this.equipo = { arma: equipo.arma, escudo: equipo.escudo };
    for (const [clave, visible] of visibilidad) {
      const geo = this.proto.grupos[clave];
      if (!geo) continue;
      this.raiz.traverse((o) => {
        const malla = o as THREE.Mesh;
        if (malla.isMesh && malla.geometry === geo) malla.visible = visible;
      });
    }
  }

  dispose(): void {
    this.material.dispose();
  }
}

/** Gestiona carga, cache y ciclo de vida de los rigs de la escena. */
export class Personajes3D {
  private protos = new Map<string, Proto>();
  /** Protos ya pintados con el aspecto de un avatar, por clase + paleta. */
  private tintados = new Map<string, Proto>();
  private rigs = new Map<IEntidadRPG, Rig>();
  private cargando = new Set<string>();
  private fallos = new Set<string>();
  private ultimo = 0;
  private base: string;

  constructor(baseUrl = '') {
    this.base = baseUrl;
  }

  /** Lanza la carga de las clases que haya en el nivel. Idempotente. */
  preparar(clases: Iterable<string>): void {
    for (const clase of clases) {
      if (this.protos.has(clase) || this.cargando.has(clase) || this.fallos.has(clase)) continue;
      const esq = MODELOS[clase];
      if (!esq) continue;
      this.cargando.add(clase);
      void cargarUtilidades().then(({ cargador }) => {
        new cargador().load(
          `${this.base}${esq.url}`,
          (gltf) => {
            try {
              this.protos.set(clase, fusionarModelo(gltf.scene, esq));
            } catch {
              this.fallos.add(clase);
            }
            this.cargando.delete(clase);
          },
          undefined,
          () => { this.fallos.add(clase); this.cargando.delete(clase); },
        );
      }).catch(() => { this.fallos.add(clase); this.cargando.delete(clase); });
    }
  }

  /** ¿Esta clase puede dibujarse ya en 3D? */
  disponible(clase: string): boolean {
    return this.protos.has(clase);
  }

  /**
   * Carga un cuerpo CON los items puestos y deja el prototipo bajo su clave.
   * Devuelve la clave; el prototipo se fusiona una sola vez aunque el cuerpo y
   * los items lleguen en llamadas separadas al cargador.
   *
   * Un item que falte no puede dejar al personaje sin cuerpo: se fusiona lo que
   * haya y la pieza que falta simplemente no se ve.
   */
  prepararEquipo(clase: string, genero: string | null | undefined, items: string[]): string {
    const clave = claveProto(clase, genero, items);
    if (this.protos.has(clave) || this.cargando.has(clave) || this.fallos.has(clave)) return clave;
    const esq = MODELOS[claveModelo(clase, genero)];
    if (!esq) return clave;
    this.cargando.add(clave);
    const fallo = () => { this.fallos.add(clave); this.cargando.delete(clave); };
    void cargarUtilidades().then(({ cargador }) => {
      const lector = new cargador();
      lector.load(`${this.base}${esq.url}`, (gltf) => {
        const raiz = gltf.scene;
        const puestos = items.filter((id) => id in ITEMS);
        let quedan = puestos.length;
        const fusionar = () => {
          try {
            this.protos.set(clave, fusionarModelo(raiz, esq));
          } catch {
            this.fallos.add(clave);
          }
          this.cargando.delete(clave);
        };
        if (quedan === 0) { fusionar(); return; }
        for (const id of puestos) {
          lector.load(
            `${this.base}${urlItem(id, genero)}`,
            (item) => { raiz.add(item.scene); if (--quedan === 0) fusionar(); },
            undefined,
            () => { if (--quedan === 0) fusionar(); },
          );
        }
      }, undefined, fallo);
    }).catch(fallo);
    return clave;
  }

  /**
   * Rig de la entidad, creándolo si toca. `null` mientras el GLB no esté listo.
   * El cuerpo se busca con los items puestos; si aún no están, se usa el cuerpo
   * solo (mejor sin el casco que sin personaje).
   */
  rigPara(entidad: IEntidadRPG, clase: string, altoCeldas: number): Rig | null {
    const existente = this.rigs.get(entidad);
    if (existente) return existente;
    const genero = entidad.apariencia?.genero;
    const clave = claveProto(clase, genero, itemsDeApariencia(entidad.apariencia, clase));
    const base = this.protos.get(clave) ?? this.protos.get(claveModelo(clase, genero));
    if (!base) return null;
    const rig = new Rig(this.protoConAspecto(entidad, clave, base), altoCeldas);
    this.rigs.set(entidad, rig);
    return rig;
  }

  /** Proto de la clase pintado con los colores del avatar (o el original). */
  private protoConAspecto(entidad: IEntidadRPG, clase: string, base: Proto): Proto {
    const zonas = entidad.apariencia?.zonas;
    if (!zonas) return base;
    const clave = `${clase}|${zonas.piel}|${zonas.pelo}|${zonas.torso}|${zonas.piernas}`;
    const guardado = this.tintados.get(clave);
    if (guardado) return guardado;
    const proto = tintar(base, zonas);
    this.tintados.set(clave, proto);
    return proto;
  }

  /** Rig ya creado de una entidad, o `null` si aún no tiene. */
  rigDe(entidad: IEntidadRPG): Rig | null {
    return this.rigs.get(entidad) ?? null;
  }

  /** Suelta el rig de una entidad que ya no se ve. */
  liberar(entidad: IEntidadRPG): void {
    const rig = this.rigs.get(entidad);
    if (!rig) return;
    rig.dispose();
    this.rigs.delete(entidad);
  }

  /** Avanza todas las animaciones con el reloj del juego. */
  actualizar(ahoraMs: number): void {
    if (this.ultimo === 0) this.ultimo = ahoraMs;
    const dt = Math.min(0.05, Math.max(0, (ahoraMs - this.ultimo) / 1000));
    this.ultimo = ahoraMs;
    for (const rig of this.rigs.values()) rig.update(dt);
  }

  estadisticas(): { rigs: number; cargados: number; fallos: string[] } {
    return { rigs: this.rigs.size, cargados: this.protos.size, fallos: [...this.fallos] };
  }
}
