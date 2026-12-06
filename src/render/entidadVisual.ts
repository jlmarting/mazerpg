/**
 * Reglas visuales de una entidad, compartidas por el renderer 2D y el 3D.
 *
 * Extraídas de `Renderer.dibujarEntidad` sin cambiar su comportamiento: la
 * cadena de fallback de sprites, el culling de vista y la niebla de guerra
 * deben dar exactamente el mismo resultado en ambos modos.
 */
import type { CameraOffset, GameConfig, IEntidadRPG } from '../types';
import type { Celda } from '../world/Celda';
import { aparienciaEfectiva } from '../core/avatarTintes';

export interface ClaveSprite {
  /** Sprite a dibujar, o `null` si toca el fallback geométrico (tumba/figura). */
  clave: string | null;
  esNPC: boolean;
  esFantasma: boolean;
  prefijo: 'npc' | 'player' | 'player_f';
  clase: string;
}

/** ¿La entidad es un fantasma? (los NPC nunca lo son). */
export function esFantasmaEntidad(entidad: IEntidadRPG): boolean {
  return entidad.tipo === undefined && (entidad as { estadoVida?: string }).estadoVida === 'fantasma';
}

/** Prefijo de asset según tipo, género y apariencia efectiva. */
export function prefijoEntidad(entidad: IEntidadRPG): {
  prefijo: 'npc' | 'player' | 'player_f';
  esNPC: boolean;
  clase: string;
} {
  const esNPC = entidad.tipo !== undefined;
  const clase = entidad.clase || entidad.tipo?.toLowerCase() || 'guerrero';
  const genero = !esNPC && aparienciaEfectiva(clase, entidad.apariencia).genero === 'f' ? 'player_f' : 'player';
  return {
    prefijo: esNPC ? 'npc' : (genero as 'player' | 'player_f'),
    esNPC,
    clase,
  };
}

/**
 * Cadena de fallback de sprites: estado exacto → estado base → idle → idle_0
 * → alias simplificado; muerto: `fallen`; fantasma: idle.
 */
export function resolverClaveSprite(
  entidad: IEntidadRPG,
  tieneSprite: (clave: string) => boolean,
): ClaveSprite {
  const { prefijo, esNPC, clase } = prefijoEntidad(entidad);
  const esFantasma = esFantasmaEntidad(entidad);

  const keyBase = `${prefijo}_${clase}_${entidad.estadoActual}`;
  const spriteKey = `${keyBase}_${entidad.frameActual}`;
  const idleKey = `${prefijo}_${clase}_idle`;

  const base: ClaveSprite = { clave: null, esNPC, esFantasma, prefijo, clase };

  if (esFantasma) {
    if (tieneSprite(idleKey)) return { ...base, clave: idleKey };
    if (tieneSprite(`${idleKey}_0`)) return { ...base, clave: `${idleKey}_0` };
    if (tieneSprite(`${prefijo}_${clase}`)) return { ...base, clave: `${prefijo}_${clase}` };
    return base;
  }

  if (entidad.estaVivo) {
    if (tieneSprite(spriteKey)) return { ...base, clave: spriteKey };
    if (tieneSprite(keyBase)) return { ...base, clave: keyBase };
    if (tieneSprite(idleKey)) return { ...base, clave: idleKey };
    if (tieneSprite(`${idleKey}_0`)) return { ...base, clave: `${idleKey}_0` };
    if (tieneSprite(`${prefijo}_${clase}`)) return { ...base, clave: `${prefijo}_${clase}` };
    return base;
  }

  const fallenKey = `${prefijo}_${clase}_fallen`;
  if (tieneSprite(fallenKey)) return { ...base, clave: fallenKey };
  if (tieneSprite(`${fallenKey}_0`)) return { ...base, clave: `${fallenKey}_0` };
  return base;
}

/**
 * ¿Debe dibujarse la entidad? Culling por vista + niebla de guerra por celda.
 * `ahora` se inyecta para poder testear el desvanecimiento.
 */
export function esEntidadVisible(
  entidad: IEntidadRPG,
  offset: CameraOffset,
  config: GameConfig,
  mapa?: Celda[][],
  ahora: number = Date.now(),
): boolean {
  const { colOffset, filaOffset } = offset;
  const { CELDAS_VISIBLES_X, CELDAS_VISIBLES_Y, TIEMPO_DESVANECIMIENTO_NIEBLA, vistaDebugActivada } = config;

  if (
    entidad.visualFila < filaOffset - 1 ||
    entidad.visualFila >= filaOffset + CELDAS_VISIBLES_Y + 1 ||
    entidad.visualColumna < colOffset - 1 ||
    entidad.visualColumna >= colOffset + CELDAS_VISIBLES_X + 1
  ) {
    return false;
  }

  if (!vistaDebugActivada && mapa) {
    const gridF = Math.round(entidad.visualFila);
    const gridC = Math.round(entidad.visualColumna);
    const celda = mapa[gridF]?.[gridC];
    if (celda) {
      const tiempoDesdeVisto = ahora - celda.ultimoAvistamiento;
      if (celda.ultimoAvistamiento === 0 || tiempoDesdeVisto > TIEMPO_DESVANECIMIENTO_NIEBLA) {
        return false;
      }
    }
  }

  return true;
}

/** Opacidad de la entidad (los fantasmas son translúcidos). */
export function alphaDeEntidad(esFantasma: boolean): number {
  return esFantasma ? 0.45 : 1;
}
