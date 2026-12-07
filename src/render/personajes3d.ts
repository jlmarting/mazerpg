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
  | 'torso' | 'cuello' | 'casco' | 'petoT' | 'escL' | 'armaR'
  | 'cadL' | 'cadR' | 'rodL' | 'rodR' | 'tobL' | 'tobR'
  | 'homL' | 'homR' | 'codL' | 'codR' | 'munL' | 'munR';

/**
 * Altura de la figura en celdas. Los NPC pequeños van a la altura de su sprite
 * (15 px de 32 ⇒ ≈0,27 celdas); minotauro y balrog se suben por ser jefes.
 * El juego multiplica además por `entidad.escalaVisual`.
 */
export const ALTO_POR_CLASE: Readonly<Record<string, number>> = {
  guerrero: 0.92,
  explorador: 0.92,
  mago: 0.92,
  goblin: 0.50,
  esqueleto: 0.55,
  orco: 0.62,
  minotauro: 0.74,
  balrog: 0.78,
};

/** Alturas de las articulaciones, en unidades de forja (comunes a todos los tipos). */
const Z = {
  tobillo: 1.9, rodilla: 7.3, cadera: 11.7, codo: 13.4, hombro: 18.0,
  muneca: 9.6, cuello: 19.8,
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
    url: 'modelos/guerrero.glb',
    hombroX: 4.128,
    caderaX: 1.872,
    variantes: { pelo: 'corto', nariz: 'recta', boca: 'neutra' },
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
  if (nombre.startsWith('casco_')) return 'casco';
  if (nombre.startsWith('escudo')) return 'escL';
  if (nombre.startsWith('arma_') || nombre.startsWith('sword_')) return 'armaR';

  if (nombre.startsWith('pelo_')) {
    return !variantes || nombre.startsWith(`pelo_${variantes.pelo}__`) ? 'cuello' : null;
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
    || nombre.startsWith('ojo_') || nombre.startsWith('brillo_') || nombre.startsWith('ceja_')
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
  if (nombre === 'hand_l') return 'munL';
  if (nombre === 'hand_r') return 'munR';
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
function pivoteDe(grupo: GrupoRig, proto: Pick<Proto, 'hombroMm' | 'caderaMm'>): [number, number, number] {
  // Unidades de forja: la geometría ya viene ×1000 desde metros, así que aquí
  // no se vuelve a escalar (si se hace, las piezas se van a 19.000 unidades).
  const y = (n: number): number => n;
  switch (grupo) {
    case 'cuello': case 'casco': return [0, y(Z.cuello), 0];
    case 'cadL': case 'rodL': case 'tobL': return [-proto.caderaMm, y(Z.cadera), 0];
    case 'cadR': case 'rodR': case 'tobR': return [proto.caderaMm, y(Z.cadera), 0];
    case 'homL': case 'codL': case 'munL': case 'escL': return [-proto.hombroMm, y(Z.hombro), 0];
    case 'homR': case 'codR': case 'munR': case 'armaR': return [proto.hombroMm, y(Z.hombro), 0];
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

/** Un personaje articulado. Las geometrías son compartidas: el rig es barato. */
export class Rig {
  readonly raiz = new THREE.Group();
  estado: EstadoPersonaje = 'idle';
  private proto: Proto;
  private material: THREE.MeshLambertMaterial;
  private t = 0;
  private fase = 0;
  private atk = 0;
  private tCaida = 0;
  private ultima: { x: number; z: number } | null = null;
  private giroY = 0;

  private torso: THREE.Group;
  private cuello: THREE.Group;
  private cadL: THREE.Group; private cadR: THREE.Group;
  private rodL: THREE.Group; private rodR: THREE.Group;
  private tobL: THREE.Group; private tobR: THREE.Group;
  private homL: THREE.Group; private homR: THREE.Group;
  private codL: THREE.Group; private codR: THREE.Group;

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

    this.torso = grupo(0, 0, 0, this.raiz);
    montar(this.torso, 'torso'); montar(this.torso, 'petoT');

    this.cuello = grupo(0, mm(Z.cuello), 0, this.raiz);
    montar(this.cuello, 'cuello'); montar(this.cuello, 'casco');

    this.cadL = grupo(-proto.caderaMm, mm(Z.cadera), 0, this.raiz);
    this.cadR = grupo(proto.caderaMm, mm(Z.cadera), 0, this.raiz);
    this.rodL = grupo(0, -mm(Z.cadera - Z.rodilla), 0, this.cadL);
    this.rodR = grupo(0, -mm(Z.cadera - Z.rodilla), 0, this.cadR);
    this.tobL = grupo(0, -mm(Z.rodilla - Z.tobillo), 0, this.rodL);
    this.tobR = grupo(0, -mm(Z.rodilla - Z.tobillo), 0, this.rodR);
    montar(this.cadL, 'cadL'); montar(this.cadR, 'cadR');
    montar(this.rodL, 'rodL'); montar(this.rodR, 'rodR');
    montar(this.tobL, 'tobL'); montar(this.tobR, 'tobR');

    this.homL = grupo(-proto.hombroMm, mm(Z.hombro), 0, this.raiz);
    this.homR = grupo(proto.hombroMm, mm(Z.hombro), 0, this.raiz);
    this.codL = grupo(0, -mm(Z.hombro - Z.codo), 0, this.homL);
    this.codR = grupo(0, -mm(Z.hombro - Z.codo), 0, this.homR);
    montar(this.homL, 'homL'); montar(this.homR, 'homR');
    montar(this.codL, 'codL'); montar(this.codR, 'codR');
    const munL = grupo(0, -mm(Z.codo - Z.muneca), 0, this.codL);
    const munR = grupo(0, -mm(Z.codo - Z.muneca), 0, this.codR);
    montar(munL, 'munL'); montar(munL, 'escL');
    montar(munR, 'munR'); montar(munR, 'armaR');
  }

  setEstado(estado: EstadoPersonaje): void {
    if (estado === this.estado && estado !== 'attacking') return;
    this.estado = estado;
    this.t = 0; this.atk = 0; this.tCaida = 0;
    this.raiz.rotation.x = 0;
  }

  /** Mira hacia donde se mueve; si está quieto, mantiene la última orientación. */
  orientar(x: number, z: number): void {
    if (!this.ultima) { this.ultima = { x, z }; return; }
    const dx = x - this.ultima.x;
    const dz = z - this.ultima.z;
    if (dx * dx + dz * dz > 1e-8) this.giroY = Math.atan2(dx, dz);
    this.ultima = { x, z };
    this.raiz.rotation.y = this.giroY;
  }

  update(dt: number): void {
    this.t += dt;
    const S = this.estado;
    if (S === 'walking') this.fase += dt * 9.0;

    if (S === 'fallen') {
      this.tCaida = Math.min(1, this.tCaida + dt / 0.45);
      const a = this.tCaida * this.tCaida;
      this.raiz.rotation.x = -Math.PI * 0.5 * a;
      this.torso.rotation.set(0, 0, 0);
      this.torso.position.y = 0;
      this.cadL.rotation.x = 0.14; this.cadR.rotation.x = -0.12;
      this.rodL.rotation.x = -0.25; this.rodR.rotation.x = -0.10;
      this.tobL.rotation.x = this.tobR.rotation.x = 0;
      this.homL.rotation.set(0.15, 0, 0.95);
      this.homR.rotation.set(0.15, 0, -0.95);
      this.codL.rotation.x = -0.35; this.codR.rotation.x = -0.35;
      return;
    }
    this.raiz.rotation.x = 0;

    if (S === 'attacking') {
      this.atk = Math.min(1, this.atk + dt / 1.05);
      const a = this.atk, c = 0.16;
      const sube = Math.min(1, a / 0.34);
      const golpe = a >= 0.34 ? Math.min(1, (a - 0.34) / 0.16) : 0;
      this.cadL.rotation.x = c * 0.75 * sube + c * 0.30 * golpe;
      this.cadR.rotation.x = -c * 0.24 * sube;
      this.rodL.rotation.x = -c * 0.30 * sube;
      this.rodR.rotation.x = -c * 0.12 * sube;
      this.tobL.rotation.x = c * 0.16 * sube; this.tobR.rotation.x = c * 0.08 * sube;
      this.torso.rotation.x = -c * 0.35 * sube + c * 0.55 * golpe;
      this.torso.rotation.y = 0.10 * (0.55 * sube - 1.15 * golpe);
      this.homR.rotation.x = -2.05 * sube + 1.13 * golpe;
      this.homR.rotation.z = -0.10 - 0.45 * golpe;
      this.codR.rotation.x = -1.05 * sube + 0.30 * golpe;
      this.homL.rotation.x = 0.15 * golpe; this.homL.rotation.z = 0.38;
      this.codL.rotation.x = -0.55;
      return;
    }

    let cadL = 0, cadR = 0, rodL = 0, rodR = 0, brazo = 0, bob = 0;
    if (S === 'walking') {
      const s = Math.sin(this.fase);
      cadL = s * 0.55; cadR = -s * 0.55;
      rodL = Math.max(0, -Math.sin(this.fase)) * 0.9;
      rodR = Math.max(0, Math.sin(this.fase)) * 0.9;
      brazo = -s * 0.45;
      bob = Math.abs(Math.sin(this.fase)) * 0.2;
      this.homL.rotation.x = -brazo; this.homL.rotation.z = 0.30; this.codL.rotation.x = -0.35;
      this.homR.rotation.x = brazo; this.homR.rotation.z = -0.10; this.codR.rotation.x = -0.20;
      this.torso.rotation.set(0.04, 0, 0);
    } else if (S === 'defending') {
      cadL = 0.12; cadR = -0.08; rodL = 0.22; rodR = 0.06;
      this.homL.rotation.x = -1.30; this.homL.rotation.z = 0.66;
      this.codL.rotation.x = -1.05;
      this.homR.rotation.x = 0.12; this.homR.rotation.z = -0.18;
      this.codR.rotation.x = -0.30;
      this.torso.rotation.set(0.10, -0.12, 0);
    } else {
      bob = Math.sin(this.t * 1.9) * 0.03;
      this.homL.rotation.set(0, 0, 0.34); this.codL.rotation.x = -0.40;
      this.homR.rotation.set(0, 0, -0.12); this.codR.rotation.x = -0.22;
      this.torso.rotation.set(0, 0, 0);
    }

    this.cadL.rotation.x = cadL; this.cadR.rotation.x = cadR;
    this.rodL.rotation.x = -rodL; this.rodR.rotation.x = -rodR;
    this.tobL.rotation.x = rodL * 0.45; this.tobR.rotation.x = rodR * 0.45;
    this.torso.position.y = bob;
  }

  /** Enciende o apaga el equipo por piezas. */
  aplicarEquipo(equipo: { casco: boolean; peto: boolean; escudo: boolean; arma: boolean }): void {
    const visibilidad: Array<[GrupoRig, boolean]> = [
      ['casco', equipo.casco], ['petoT', equipo.peto],
      ['escL', equipo.escudo], ['armaR', equipo.arma],
    ];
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

  /** Rig de la entidad, creándolo si toca. `null` mientras el GLB no esté listo. */
  rigPara(entidad: IEntidadRPG, clase: string, altoCeldas: number): Rig | null {
    const existente = this.rigs.get(entidad);
    if (existente) return existente;
    const base = this.protos.get(clase);
    if (!base) return null;
    const rig = new Rig(this.protoConAspecto(entidad, clase, base), altoCeldas);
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
