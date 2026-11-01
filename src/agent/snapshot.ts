import { ACCIONES_VALIDAS, type IdAccion } from '../ui/keybinds';
import type { EventoAgente } from './registroAgente';

export const VERSION_SNAPSHOT_AGENTE = 1;

export interface MurosSnapshot {
  superior: boolean;
  inferior: boolean;
  izquierdo: boolean;
  derecho: boolean;
}

export interface EnemigoSnapshot {
  id: number;
  tipo: string;
  fila: number;
  columna: number;
  vidaActual: number;
  vidaMaxima: number;
  distancia: number;
  enCombate: boolean;
}

export interface DropSnapshot {
  fila: number;
  columna: number;
  id: string;
  cantidad: number;
  distancia: number;
}

export interface HabilidadSnapshot {
  accion: IdAccion;
  tecla: string;
}

export interface SnapshotAgente {
  version: number;
  sesion: {
    idLocal: string | null;
    esHost: boolean;
    modo: string;
    partidaId: string | null;
    nodoActivoId: string | null;
    motorIniciado: boolean;
    juegoTerminado: boolean;
    mundoSincronizado: boolean;
  };
  personaje: {
    nombre: string;
    clase: string;
    fila: number;
    columna: number;
    vidaActual: number;
    vidaMaxima: number;
    fuerza: number;
    agilidad: number;
    inteligencia: number;
    puntosExperiencia: number;
    personajeCreado: boolean;
  };
  entorno: {
    mapa: {
      filas: number;
      columnas: number;
      celda: { muros: MurosSnapshot; transitable: boolean } | null;
    };
    enemigos: EnemigoSnapshot[];
    drops: DropSnapshot[];
    casa: { existe: boolean };
  };
  inventario: {
    mochila: Record<string, number>;
    bulto: string[];
    equipo: Record<string, string | null>;
    peso: number;
    capacidad: number;
    penalizacion: { ataque: number; defensa: number; movimiento: number };
  };
  habilidades: HabilidadSnapshot[];
  eventos: EventoAgente[];
}

/** Forma mínima del juego que el snapshot necesita (duck typing, sin importar main.ts). */
export interface JuegoAgenteLike {
  network?: { idLocal?: string; idPartidaActual?: string | null };
  esHost?: boolean;
  partidaIdDesdeUrl?: string | null;
  gestorMundo?: { nodoActivoId?: string | null };
  motorIniciado?: boolean;
  juegoTerminado?: boolean;
  mundoSincronizado?: boolean;
  protagonista: any;
  mapaLaberinto?: any[][];
  listaDeEnemigos?: any[];
  dropsSuelo?: any[];
  housing?: { hayCasaGuardada?: () => boolean };
  keybinds?: Record<IdAccion, string>;
  registroAgente?: { snapshot?: () => EventoAgente[] };
}

export function distanciaManhattan(f1: number, c1: number, f2: number, c2: number): number {
  return Math.abs(f1 - f2) + Math.abs(c1 - c2);
}

const DIRECCIONES: Record<string, string> = {
  arriba: 'ArrowUp',
  norte: 'ArrowUp',
  up: 'ArrowUp',
  w: 'ArrowUp',
  arrowup: 'ArrowUp',
  abajo: 'ArrowDown',
  sur: 'ArrowDown',
  down: 'ArrowDown',
  s: 'ArrowDown',
  arrowdown: 'ArrowDown',
  izquierda: 'ArrowLeft',
  oeste: 'ArrowLeft',
  left: 'ArrowLeft',
  a: 'ArrowLeft',
  arrowleft: 'ArrowLeft',
  derecha: 'ArrowRight',
  este: 'ArrowRight',
  right: 'ArrowRight',
  d: 'ArrowRight',
  arrowright: 'ArrowRight',
};

/** Normaliza una dirección (ES/EN/wasd/flecha) a la tecla `e.key` que acepta el juego. */
export function direccionATecla(direccion: unknown): string | null {
  if (typeof direccion !== 'string') return null;
  return DIRECCIONES[direccion.trim().toLowerCase()] ?? null;
}

export function accionesDisponibles(keybinds: Record<IdAccion, string>): HabilidadSnapshot[] {
  return ACCIONES_VALIDAS.map((accion) => ({ accion, tecla: keybinds[accion] ?? '' }));
}

/**
 * Mapa compacto para navegación del agente: una matriz de bitmasks por celda.
 * Bit 1 = muro superior, 2 = inferior, 4 = izquierdo, 8 = derecho, 16 = transitable.
 * Payload mucho menor que un snapshot con objetos por celda (60×60 ≈ 3.600 números).
 */
export function mapaCompacto(game: JuegoAgenteLike): { filas: number; columnas: number; celdas: number[][] } {
  const mapa = game.mapaLaberinto ?? [];
  return {
    filas: mapa.length,
    columnas: mapa[0]?.length ?? 0,
    celdas: mapa.map((fila) =>
      fila.map((c) =>
        (c?.muros?.superior ? 1 : 0) |
        (c?.muros?.inferior ? 2 : 0) |
        (c?.muros?.izquierdo ? 4 : 0) |
        (c?.muros?.derecho ? 8 : 0) |
        (c?.esTransitable ? 16 : 0),
      ),
    ),
  };
}

/** Snapshot de solo lectura y serializable (JSON) del estado del juego para el agente. */
export function construirSnapshot(game: JuegoAgenteLike): SnapshotAgente {
  const p = game.protagonista ?? {};
  const mapa = game.mapaLaberinto ?? [];
  const fila = Number(p.fila ?? 0);
  const columna = Number(p.columna ?? 0);
  const celda = mapa[fila]?.[columna];

  return {
    version: VERSION_SNAPSHOT_AGENTE,
    sesion: {
      idLocal: game.network?.idLocal ?? null,
      esHost: !!game.esHost,
      modo: String((game as any).modoMultijugador ?? 'desconocido'),
      partidaId: game.network?.idPartidaActual ?? game.partidaIdDesdeUrl ?? null,
      nodoActivoId: game.gestorMundo?.nodoActivoId ?? null,
      motorIniciado: !!game.motorIniciado,
      juegoTerminado: !!game.juegoTerminado,
      mundoSincronizado: !!game.mundoSincronizado,
    },
    personaje: {
      nombre: String(p.nombre ?? ''),
      clase: String(p.clase ?? ''),
      fila,
      columna,
      vidaActual: Number(p.vidaActual ?? 0),
      vidaMaxima: Number(p.vidaMaxima ?? 0),
      fuerza: Number(p.fuerza ?? 0),
      agilidad: Number(p.agilidad ?? 0),
      inteligencia: Number(p.inteligencia ?? 0),
      puntosExperiencia: Number(p.puntosExperiencia ?? 0),
      personajeCreado: !!p.personajeCreado,
    },
    entorno: {
      mapa: {
        filas: mapa.length,
        columnas: mapa[0]?.length ?? 0,
        celda: celda
          ? {
              muros: {
                superior: !!celda.muros?.superior,
                inferior: !!celda.muros?.inferior,
                izquierdo: !!celda.muros?.izquierdo,
                derecho: !!celda.muros?.derecho,
              },
              transitable: !!celda.esTransitable,
            }
          : null,
      },
      enemigos: (game.listaDeEnemigos ?? [])
        .filter((e) => e?.estaVivo)
        .map((e) => ({
          id: Number(e.id ?? 0),
          tipo: String(e.tipo ?? ''),
          fila: Number(e.fila ?? 0),
          columna: Number(e.columna ?? 0),
          vidaActual: Number(e.vidaActual ?? 0),
          vidaMaxima: Number(e.vidaMaxima ?? 0),
          distancia: distanciaManhattan(fila, columna, Number(e.fila ?? 0), Number(e.columna ?? 0)),
          enCombate: !!e.enCombateCon,
        }))
        .sort((a, b) => a.distancia - b.distancia),
      drops: (game.dropsSuelo ?? []).map((d) => ({
        fila: Number(d.f ?? 0),
        columna: Number(d.c ?? 0),
        id: String(d.id ?? ''),
        cantidad: Number(d.cantidad ?? 0),
        distancia: distanciaManhattan(fila, columna, Number(d.f ?? 0), Number(d.c ?? 0)),
      })),
      casa: { existe: typeof game.housing?.hayCasaGuardada === 'function' ? !!game.housing.hayCasaGuardada() : false },
    },
    inventario: {
      mochila: { ...(p.inventario ?? {}) },
      bulto: [...(p.bulto ?? [])],
      equipo: { ...(p.equipo ?? {}) },
      peso: typeof p.peso === 'function' ? Number(p.peso()) : 0,
      capacidad: typeof p.capacidadMaxima === 'function' ? Number(p.capacidadMaxima()) : 0,
      penalizacion: typeof p.penalizacion === 'function' ? { ...p.penalizacion() } : { ataque: 0, defensa: 0, movimiento: 0 },
    },
    habilidades: accionesDisponibles(game.keybinds ?? ({} as Record<IdAccion, string>)),
    eventos: typeof game.registroAgente?.snapshot === 'function' ? game.registroAgente.snapshot() : [],
  };
}
