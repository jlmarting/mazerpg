/**
 * Adaptador del avatar 3D para la aventura.
 *
 * El runtime, el contrato y los GLB vienen del taller de personajes
 * (`~/mazerpg-lab`) vendorizados en `src/render/`. Aquí solo se decide qué
 * clase, qué equipo y qué tintes lleva el jugador, y se mantiene el `Rig`.
 */
import type { Rig } from '../../render/personajes3d';
import {
  ITEMS,
  Personajes3D,
  altoDeClase,
  itemsDeApariencia,
} from '../../render/personajes3d';
import type { IEntidadRPG } from '../../types';
import type { AparienciaAvatar, RanuraEquipo } from '../../core/avatarTintes';
import { EQUIPO_INICIAL, EQUIPO_POR_CLASE, PALETAS } from '../../config/apariencia';

export type ZonasAvatar = AparienciaAvatar['zonas'];

export interface OpcionesAvatar {
  clase: string;
  equipo: Partial<Record<RanuraEquipo, string | null>>;
  zonas: ZonasAvatar;
}

/** Clases humanas jugables; las especies quedan para el juego principal. */
export const CLASES_JUGABLES: readonly string[] = [
  'guerrero',
  'guerrero_f',
  'explorador',
  'explorador_f',
  'mago',
  'mago_f',
];

export const RANURAS_EDITOR: readonly RanuraEquipo[] = [
  'cabeza',
  'cuello',
  'torso',
  'espalda',
  'hombros',
  'brazos',
  'manos',
  'cintura',
  'cadera',
  'muslo',
  'rodilla',
  'espinilla',
  'pies',
  'arma',
  'escudo',
];

const NOMBRE_RANURA: Record<RanuraEquipo, string> = {
  cabeza: 'Cabeza',
  cuello: 'Cuello',
  torso: 'Torso',
  espalda: 'Espalda',
  hombros: 'Hombros',
  brazos: 'Brazos',
  manos: 'Manos',
  cintura: 'Cintura',
  cadera: 'Cadera',
  muslo: 'Muslos',
  rodilla: 'Rodillas',
  espinilla: 'Espinillas',
  pies: 'Pies',
  arma: 'Arma',
  escudo: 'Escudo',
};

export function nombreDeRanura(ranura: RanuraEquipo): string {
  return NOMBRE_RANURA[ranura];
}

export function claseBase(clase: string): string {
  return clase.endsWith('_f') ? clase.slice(0, -2) : clase;
}

export function generoDeClase(clase: string): 'm' | 'f' {
  return clase.endsWith('_f') ? 'f' : 'm';
}

export function equipoPorClase(clase: string): Partial<Record<RanuraEquipo, string>> {
  return { ...(EQUIPO_POR_CLASE[clase] ?? EQUIPO_POR_CLASE[claseBase(clase)] ?? EQUIPO_INICIAL) };
}

/** Ids ordenados de una ranura del catálogo. */
export function itemsPorRanura(ranura: RanuraEquipo): string[] {
  return Object.keys(ITEMS)
    .filter((id) => ITEMS[id].ranura === ranura)
    .sort();
}

export function avatarPorDefecto(): OpcionesAvatar {
  return {
    clase: 'explorador',
    equipo: equipoPorClase('explorador'),
    zonas: {
      piel: PALETAS.piel[0],
      pelo: PALETAS.pelo[0],
      torso: PALETAS.torso[0],
      piernas: PALETAS.piernas[0],
    },
  };
}

function sanearZonas(valor: unknown): ZonasAvatar {
  const defecto = avatarPorDefecto().zonas;
  if (!valor || typeof valor !== 'object') return { ...defecto };
  const entrada = valor as Record<string, unknown>;
  const zonas: ZonasAvatar = { ...defecto };
  for (const zona of ['piel', 'pelo', 'torso', 'piernas'] as const) {
    const color = entrada[zona];
    if (typeof color === 'string' && PALETAS[zona].includes(color)) zonas[zona] = color;
  }
  return zonas;
}

function sanearEquipo(valor: unknown, clase: string): Partial<Record<RanuraEquipo, string | null>> {
  if (!valor || typeof valor !== 'object') return equipoPorClase(clase);
  const entrada = valor as Record<string, unknown>;
  const equipo: Partial<Record<RanuraEquipo, string | null>> = {};
  const usados = new Set<string>();
  for (const ranura of RANURAS_EDITOR) {
    const id = entrada[ranura];
    if (id === null) {
      equipo[ranura] = null;
      continue;
    }
    if (typeof id !== 'string' || usados.has(id)) continue;
    if (ITEMS[id]?.ranura !== ranura) continue;
    equipo[ranura] = id;
    usados.add(id);
  }
  return equipo;
}

export function sanearAvatar(valor: unknown): OpcionesAvatar {
  if (!valor || typeof valor !== 'object') return avatarPorDefecto();
  const entrada = valor as Record<string, unknown>;
  const clase =
    typeof entrada.clase === 'string' && CLASES_JUGABLES.includes(entrada.clase)
      ? entrada.clase
      : avatarPorDefecto().clase;
  return {
    clase,
    equipo: sanearEquipo(entrada.equipo, clase),
    zonas: sanearZonas(entrada.zonas),
  };
}

export function aparienciaDe(opciones: OpcionesAvatar): AparienciaAvatar {
  return {
    formato: 2,
    genero: generoDeClase(opciones.clase),
    piezas: { pelo: null, torso: null, piernas: null, casco: null },
    equipo3d: opciones.equipo,
    zonas: opciones.zonas,
  };
}

export function itemsVisibles(opciones: OpcionesAvatar): string[] {
  return itemsDeApariencia({ equipo3d: opciones.equipo }, opciones.clase);
}

/** Entidad mínima que satisface al adaptador de personajes. */
class EntidadAvatar implements IEntidadRPG {
  fila = 0;
  columna = 0;
  visualFila = 0;
  visualColumna = 0;
  nombre = 'avatar';
  fuerza = 10;
  agilidad = 10;
  inteligencia = 10;
  vidaActual = 10;
  vidaMaxima = 10;
  estaVivo = true;
  estadoVida: 'vivo' | 'fantasma' | 'fuera' = 'vivo';
  cuerpoF: number | null = null;
  cuerpoC: number | null = null;
  estaCaminando = false;
  enCombateCon: IEntidadRPG | null = null;
  puntosExperiencia = 0;
  inmunidadHasta = 0;
  bubbleChat: { texto: string; expira: number } | null = null;
  estadoActual: 'idle' | 'walking' | 'attacking' | 'defending' | 'fallen' = 'idle';
  frameActual = 0;
  apariencia?: AparienciaAvatar;

  recibirDano(): number {
    return 0;
  }
  obtenerIniciativa(): number {
    return 0;
  }
  generarAtaque(): number {
    return 0;
  }
  generarDefensa(): number {
    return 0;
  }
  actualizarEstado(): void {
    // Sin dominio de combate en la aventura.
  }
}

export class AvatarJugador {
  private personajes = new Personajes3D('');
  private entidad = new EntidadAvatar();
  private rig: Rig | null = null;

  get raiz() {
    return this.rig?.raiz ?? null;
  }

  get cargado(): boolean {
    return this.rig !== null;
  }

  async cargar(opciones: OpcionesAvatar, altoCeldas?: number): Promise<Rig | null> {
    const alto = altoCeldas ?? (altoDeClase(opciones.clase) ?? 0.92) * 0.85;
    this.entidad.apariencia = aparienciaDe(opciones);
    const items = itemsVisibles(opciones);
    this.personajes.prepararEquipo(opciones.clase, generoDeClase(opciones.clase), items);

    const inicio = Date.now();
    while (Date.now() - inicio < 5000) {
      const rig = this.personajes.rigPara(this.entidad, opciones.clase, alto);
      if (rig) {
        this.rig = rig;
        rig.setEstado('idle');
        return rig;
      }
      await new Promise((resolver) => setTimeout(resolver, 40));
    }
    return null;
  }

  estado(estado: 'idle' | 'walking'): void {
    this.rig?.setEstado(estado);
  }

  /**
   * Oculta la cabeza y el pelo/casco en primera persona y en el nivel nariz:
   * la cámara está dentro del cráneo y el cuerpo real sigue visible.
   */
  ocultarCabeza(ocultar: boolean): void {
    const cuello = this.rig?.joint('cuello');
    if (cuello) cuello.visible = !ocultar;
  }

  actualizar(ahoraMs: number): void {
    this.personajes.actualizar(ahoraMs);
  }

  liberar(): void {
    this.personajes.dispose();
    this.rig = null;
  }
}
