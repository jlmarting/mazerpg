import { Celda } from '../world/Celda';
import type { NodoMundo } from '../world/mundo';
import type { AparienciaAvatar } from '../core/avatarTintes';

export type { ZonaAvatar, AparienciaAvatar } from '../core/avatarTintes';

export interface GameConfig {
    NUMERO_FILAS: number;
    NUMERO_COLUMNAS: number;
    TAMANO_CELDA: number;
    ALTO_UI_TOP: number;
    ALTO_UI_BOTTOM: number;
    RADIO_VISION: number;
    radioSim: number;
    radioVis: number;
    TIEMPO_DESVANECIMIENTO_NIEBLA: number;
    CELDAS_VISIBLES_X: number;
    CELDAS_VISIBLES_Y: number;
    vistaDebugActivada: boolean;
    dificultad: 'facil' | 'medio' | 'dificil' | 'locura';
    zoom: number;
    targetZoom: number;
    autoZoom: boolean;
    tickRate: number;
}

export interface CameraOffset {
    colOffset: number;
    filaOffset: number;
}

export interface IEntidadRPG {
    fila: number;
    columna: number;
    visualFila: number;
    visualColumna: number;
    nombre: string;
    fuerza: number;
    agilidad: number;
    inteligencia: number;
    vidaActual: number;
    vidaMaxima: number;
    estaVivo: boolean;
    estadoVida?: 'vivo' | 'fantasma' | 'fuera';
    cuerpoF?: number | null;
    cuerpoC?: number | null;
    estaCaminando: boolean;
    enCombateCon: IEntidadRPG | null;
    puntosExperiencia: number;
    inmunidadHasta: number;
    bubbleChat: { texto: string, expira: number } | null;

    // Propiedades para renderizado
    estadoActual: 'idle' | 'walking' | 'attacking' | 'defending' | 'fallen';
    frameActual: number;
    /** Multiplicador visual (p. ej. Balrog 1,5). No cambia la colisión. */
    escalaVisual?: number;
    clase?: string;
    tipo?: string;
    color?: string;
    apariencia?: AparienciaAvatar;

    recibirDano(cantidad: number, atacante?: IEntidadRPG | null): number;
    obtenerIniciativa(): number;
    generarAtaque(): number;
    generarDefensa(): number;
    actualizarEstado(): void;
}

export interface IGame {
    mapaLaberinto: Celda[][];
    config: GameConfig;
    protagonista: IEntidadRPG;
    listaDeEnemigos: IEntidadRPG[];
    jugadoresRemotos: Map<string, any>;
    esHost: boolean;
    juegoTerminado: boolean;
    firebase: any;
    network: any;
    ui: any;
    renderer: any;
    registrarEventoLog(mensaje: string): void;
    resolverRondaDeCombate(pA: IEntidadRPG, pB: IEntidadRPG): void;
    iniciarCombate(atacante: IEntidadRPG, objetivo: IEntidadRPG): void;
    intentarRehuirCombate(l: IEntidadRPG): boolean;
    procesarMensajeMultiplayer(msg: any, idEmisor: string): void;
    cancelarTruequesDe(id: string): void;
    iniciarEleccionHost(hostCaidoPorCierre?: boolean): void;
    unirseAPartidaFirestore(id: string): Promise<void>;
    obtenerEntidadPorNombre(nombre: string): IEntidadRPG | null;
    iniciarMotorJuego(): void;
    nodoActivo: NodoMundo | null;
    /** Convierte una celda local del nodo activo a coordenadas de mundo. */
    worldDesdeCeldaActiva(fila: number, columna: number): { fila: number; columna: number };
}
