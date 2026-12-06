/**
 * Contrato de la capa de presentación. Tanto el renderer 2D clásico como el
 * 3D cenital lo implementan; `main.ts` habla solo contra esta interfaz.
 *
 * El dominio (mundo, entidades, red) no conoce ni el canvas ni three.js: este
 * contrato es la frontera.
 */
import type { Renderer, NodoRenderEntry } from '../core/Renderer';
import type { NivelNodo } from '../world/streaming';
import type { Ambiente } from '../world/ambiente';
import type { CameraOffset, GameConfig, IEntidadRPG } from '../types';
import type { Celda } from '../world/Celda';
import type { AjustesNiebla } from './niebla';

export interface DropsSuelo {
  f: number;
  c: number;
  id: string;
}

export interface RenderBackend {
  /** Identificador del backend (útil para smokes y depuración). */
  readonly modo: '2d' | '3d';

  /** Limpia el frame anterior (2D: canvas; 3D: HUD y buffer de escena). */
  limpiar(): void;

  /** Aplica el zoom de cámara. */
  aplicarZoom(config: GameConfig): void;

  /** Restaura la transformación de cámara (2D: `ctx.restore`; 3D: no-op). */
  finalizarZoom(): void;

  /** Offset de cámara en celdas de mundo para centrar al protagonista. */
  obtenerOffsetCamaraMundo(
    worldVisual: { fila: number; columna: number },
    config: GameConfig,
  ): CameraOffset;

  /** Tema visual del nodo activo. */
  setAmbiente(ambiente: Ambiente): void;

  /** Portales de housing activos (ids de nodo destino). */
  setPortalesHousing(ids: ReadonlySet<string>): void;

  /** Portales de housing inactivos (se dibujan apagados). */
  setPortalesHousingInactivos(ids: ReadonlySet<string>): void;

  /** Niveles de streaming por nodo (activo/hot/lod/cold). */
  aplicarNiveles(
    niveles: ReadonlyMap<string, NivelNodo>,
    nodos: ReadonlyArray<{ nodo: NodoRenderEntry['nodo']; transform: { df: number; dc: number } }>,
  ): void;

  /** Dibuja el mundo visible (nodos con su transform absoluto). */
  dibujarMundo(
    nodos: ReadonlyArray<NodoRenderEntry>,
    offsetMundo: CameraOffset,
    config: GameConfig,
    drops?: DropsSuelo[],
    nodoActivoId?: string,
    persistenceOverride?: number,
  ): void;

  /** Dibuja una entidad (jugador, NPC) en coordenadas locales del nodo activo. */
  dibujarEntidad(
    entidad: IEntidadRPG,
    offset: CameraOffset,
    config: GameConfig,
    mapaLaberinto?: Celda[][],
  ): void;

  /** Cuerpo de fantasma (debajo de la entidad). */
  dibujarCuerpoFantasma(
    entidad: IEntidadRPG,
    offset: CameraOffset,
    config: GameConfig,
    mapaLaberinto?: Celda[][],
  ): void;

  dibujarProyectil(proyectil: any, offset: CameraOffset, config: GameConfig): void;
  dibujarFreeze(efecto: any, offset: CameraOffset, config: GameConfig): void;
  dibujarWhirlwind(efecto: any, offset: CameraOffset, config: GameConfig): void;
  dibujarRadar(radar: any, offset: CameraOffset, config: GameConfig, localId?: string): void;

  /** Viñeta / oscurecimiento de bordes. */
  dibujarViñeta(
    colJugador: number,
    filaJugador: number,
    offset: CameraOffset,
    config: GameConfig,
  ): void;

  /** Marcadores de dirección de movimiento. */
  dibujarMarcadoresMovimiento(config: GameConfig): void;

  /** HUD superior/inferior (paneles, barras, textos). */
  dibujarUI(game: any): void;

  /** Invalida el cache de mapas (los nodos se repintan). */
  invalidarCacheLaberinto(): void;

  /** Contexto 2D para capas de UI que dibujan directamente (textos flotantes). */
  getCtx(): CanvasRenderingContext2D;

  /** Redimensiona/reajusta la superficie de dibujo (opcional). */
  redimensionar?(): void;

  /** Traduce un toque en pantalla a una dirección de rejilla (solo 3D con cámara girada). */
  direccionTap?(dx: number, dy: number): { df: number; dc: number } | null;

  /** Ajusta la niebla en vivo (solo el backend 3D la implementa). */
  ajustarNiebla?(ajustes: Partial<AjustesNiebla>): void;

  /** Entidad del jugador local (el 3D la dibuja siempre por encima de los muros). */
  entidadLocal?: IEntidadRPG | null;

  // --- Recursos compartidos con la UI ---
  spriteManager: Renderer['spriteManager'];
  avatarCompositor: Renderer['avatarCompositor'];
  mostrarAvataresCustom: boolean;
  avataresOcultos: Set<string>;
}
