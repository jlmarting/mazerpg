/**
 * Personajes 3D — adaptador del juego sobre el runtime compartido.
 *
 * El núcleo (esqueleto, poses, clips de ataque, equipo y tinte) vive en
 * `./runtime/personajes-runtime`, copia vendorizada del taller
 * (`~/mazerpg-lab/runtime`). Aquí quedan solo las cosas del consumidor:
 *
 *  - el contrato (`personajes.contract.json`) y el perfil de clases;
 *  - `IEntidadRPG`, `RanuraEquipo`, equipos por clase y alturas en celdas;
 *  - la carga perezosa de GLB, la caché de protos y el fallback a sprite
 *    (el que dibuja sigue siendo `Renderer3D`, este módulo no pinta escena).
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
import type { GLTFLoader as CargadorGLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { mergeGeometries as FusionarGeometrias } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { IEntidadRPG } from '../types';
import type { RanuraEquipo } from '../core/avatarTintes';
import { EQUIPO_INICIAL, EQUIPO_POR_CLASE } from '../config/apariencia';
import CONTRATO_JSON from './personajes.contract.json';
import PERFIL_JSON from './personajes.perfil.json';
import {
  Rig, Z, grupoDeNodo, pivoteDe, zonaDeMaterial, fusionarModelo, tintar,
} from './runtime/personajes-runtime';
import type {
  EstadoPersonaje, EsqueletoClase, GrupoRig, Joints, Proto, ZonaColor, ZonasTinte,
} from './runtime/personajes-runtime';

export { Rig, Z, grupoDeNodo, pivoteDe, zonaDeMaterial, fusionarModelo, tintar };
export type {
  EstadoPersonaje, EsqueletoClase, GrupoRig, Joints, Proto, ZonaColor, ZonasTinte,
};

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

interface ContratoBase {
  gender: string | null;
  glb: string;
  shoulder_x: number;
  hip_x: number;
  joints: Record<string, number>;
  variants: Record<string, string>;
  embedded_equipment: boolean;
}
interface ContratoItem {
  slot: string;
  material: string;
  pieces: number;
  glb: { m: string; f: string };
}
interface Contrato {
  schema: number;
  version: string;
  format: string;
  units: string;
  forge: { git: string; compiler: string };
  joints: Record<string, string>;
  bases: Record<string, ContratoBase>;
  items: Record<string, ContratoItem>;
  poses: Record<string, unknown>;
}
interface PerfilClase {
  base: string;
  heightCells: number;
  url?: string;
  variants?: { pelo?: string; nariz?: string; boca?: string };
  equipment?: Record<string, string>;
  attack?: string;
}
interface Perfil {
  schema: number;
  consumer: string;
  bundle: string;
  classes: Record<string, PerfilClase>;
  slots: Record<string, string>;
  zones: Record<string, string>;
  states: Record<string, string>;
}

const CONTRATO = CONTRATO_JSON as unknown as Contrato;
const PERFIL = PERFIL_JSON as unknown as Perfil;

/** Tabla de articulaciones de una base; la Z global es solo el respaldo de los humanos. */
export function jointsDeBase(base: ContratoBase): Joints {
  const j = base.joints;
  return {
    tobillo: j.ankle ?? Z.tobillo,
    rodilla: j.knee ?? Z.rodilla,
    cadera: j.hip ?? Z.cadera,
    espina: j.spine ?? Z.espina,
    cintura: j.waist ?? Z.cintura,
    codo: j.elbow ?? Z.codo,
    hombro: j.shoulder ?? Z.hombro,
    muneca: j.wrist ?? Z.muneca,
    cuello: j.neck ?? Z.cuello,
  };
}

/** Altura de cada clase, en celdas, tal como la declara el perfil del consumidor. */
export const ALTO_POR_CLASE: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(PERFIL.classes).map(([clase, ficha]) => [clase, ficha.heightCells]),
);

function construirModelos(): Record<string, EsqueletoClase> {
  const out: Record<string, EsqueletoClase> = {};
  for (const [clase, ficha] of Object.entries(PERFIL.classes)) {
    const base = CONTRATO.bases[ficha.base];
    if (!base) {
      console.warn(`personajes3d: la clase ${clase} apunta a una base desconocida (${ficha.base})`);
      continue;
    }
    out[clase] = {
      url: ficha.url ?? base.glb,
      hombroX: base.shoulder_x,
      caderaX: base.hip_x,
      variantes: {
        pelo: ficha.variants?.pelo ?? base.variants.hair ?? 'corto',
        nariz: ficha.variants?.nariz ?? base.variants.nose ?? 'recta',
        boca: ficha.variants?.boca ?? base.variants.mouth ?? 'neutra',
      },
      joints: jointsDeBase(base),
    };
  }
  return out;
}

export const MODELOS: Readonly<Record<string, EsqueletoClase>> = construirModelos();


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

const MATERIAL_ES: Record<string, ItemEquipo['material']> = {
  steel: 'acero', iron: 'hierro', gold: 'oro', leather: 'cuero', cloth: 'tela', wood: 'madera',
};

const SLOT_ES: Record<string, RanuraEquipo> = Object.fromEntries(
  Object.entries(PERFIL.slots).map(([es, en]) => [en, es as RanuraEquipo]),
);

function construirItems(): Record<string, ItemEquipo> {
  const out: Record<string, ItemEquipo> = {};
  for (const [id, item] of Object.entries(CONTRATO.items)) {
    const ranura = SLOT_ES[item.slot];
    const material = MATERIAL_ES[item.material];
    if (!ranura || !material) {
      console.warn(`personajes3d: item ${id} con slot/material desconocido (${item.slot}/${item.material})`);
      continue;
    }
    out[id] = { nombre: id, ranura, material };
  }
  return out;
}

export const ITEMS: Record<string, ItemEquipo> = construirItems();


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

/** URL del GLB de un item: el contrato la declara por género. */
export function urlItem(id: string, genero?: string | null): string {
  const item = CONTRATO.items[id];
  if (item) {
    // El contrato declara las rutas de item sin el prefijo `modelos/` que sí
    // llevan las bases; se normaliza aquí para que el cargador use una sola
    // raíz pública. (Corrección del consumidor sobre el contrato del taller.)
    const ruta = item.glb[genero === 'f' ? 'f' : 'm'];
    return ruta.startsWith('modelos/') ? ruta : `modelos/${ruta}`;
  }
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

/**
 * Libera las geometrías fusionadas de un proto. El `Rig` solo dispone su
 * material porque las geometrías son compartidas entre rigs; el dueño del
 * proto es quien debe soltarlas.
 */
export function liberarProto(proto: Proto): void {
  for (const geometria of Object.values(proto.grupos)) geometria?.dispose();
}

/** Gestiona carga, cache y ciclo de vida de los rigs de la escena. */
export class Personajes3D {
  private protos = new Map<string, Proto>();
  /** Protos ya pintados con el aspecto de un avatar, por clase + paleta. */
  private tintados = new Map<string, Proto>();
  private rigs = new Map<IEntidadRPG, Rig>();
  private cargando = new Set<string>();
  private fallos = new Set<string>();
  private desmontado = false;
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
      void cargarUtilidades().then(({ cargador, fusionar }) => {
        new cargador().load(
          `${this.base}${esq.url}`,
          (gltf) => {
            try {
              const proto = fusionarModelo(gltf.scene, esq, fusionar);
              if (this.desmontado) liberarProto(proto);
              else this.protos.set(clase, proto);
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
    void cargarUtilidades().then(({ cargador, fusionar }) => {
      const lector = new cargador();
      lector.load(`${this.base}${esq.url}`, (gltf) => {
        const raiz = gltf.scene;
        const puestos = items.filter((id) => id in ITEMS);
        let quedan = puestos.length;
        const fusionarProto = () => {
          try {
            const proto = fusionarModelo(raiz, esq, fusionar);
            if (this.desmontado) liberarProto(proto);
            else this.protos.set(clave, proto);
          } catch {
            this.fallos.add(clave);
          }
          this.cargando.delete(clave);
        };
        if (quedan === 0) { fusionarProto(); return; }
        for (const id of puestos) {
          lector.load(
            `${this.base}${urlItem(id, genero)}`,
            (item) => { raiz.add(item.scene); if (--quedan === 0) fusionarProto(); },
            undefined,
            () => { if (--quedan === 0) fusionarProto(); },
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
    const esq = MODELOS[claveModelo(clase, genero)] ?? MODELOS[clase];
    if (!esq) return null;
    const rig = new Rig(this.protoConAspecto(entidad, clave, base), altoCeldas, esq.joints);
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

  /**
   * Libera rigs, protos y tintados de esta instancia. Una instancia desmontada
   * no se reutiliza; el consumidor crea otra. Las cargas en vuelo que terminen
   * después se descartan y se liberan al llegar.
   */
  dispose(): void {
    this.desmontado = true;
    for (const rig of this.rigs.values()) rig.dispose();
    this.rigs.clear();
    for (const proto of this.protos.values()) liberarProto(proto);
    this.protos.clear();
    for (const proto of this.tintados.values()) liberarProto(proto);
    this.tintados.clear();
    this.cargando.clear();
    this.fallos.clear();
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
