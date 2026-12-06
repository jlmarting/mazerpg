import {
  alphaDeEntidad,
  esEntidadVisible,
  esFantasmaEntidad,
  prefijoEntidad,
  resolverClaveSprite,
} from './entidadVisual';
import type { CameraOffset, GameConfig, IEntidadRPG } from '../types';
import { Celda } from '../world/Celda';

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

const CONFIG: GameConfig = {
  NUMERO_FILAS: 80,
  NUMERO_COLUMNAS: 80,
  TAMANO_CELDA: 32,
  ALTO_UI_TOP: 60,
  ALTO_UI_BOTTOM: 100,
  RADIO_VISION: 3,
  radioSim: 3,
  radioVis: 3,
  TIEMPO_DESVANECIMIENTO_NIEBLA: 10000,
  CELDAS_VISIBLES_X: 40,
  CELDAS_VISIBLES_Y: 20,
  vistaDebugActivada: false,
  dificultad: 'medio',
  zoom: 1,
  targetZoom: 1,
  autoZoom: false,
  tickRate: 10,
};

const OFFSET: CameraOffset = { colOffset: 0, filaOffset: 0 };

function jugador(extra: Partial<IEntidadRPG> = {}): IEntidadRPG {
  return {
    fila: 0,
    columna: 0,
    visualFila: 0,
    visualColumna: 0,
    nombre: 'P',
    fuerza: 1,
    agilidad: 1,
    inteligencia: 1,
    vidaActual: 10,
    vidaMaxima: 10,
    estaVivo: true,
    estaCaminando: false,
    enCombateCon: null,
    puntosExperiencia: 0,
    inmunidadHasta: 0,
    bubbleChat: null,
    estadoActual: 'idle',
    frameActual: 0,
    clase: 'guerrero',
    ...extra,
  } as unknown as IEntidadRPG;
}

function mapaCon(ultimoAvistamiento: number): Celda[][] {
  const mapa: Celda[][] = [];
  for (let f = 0; f < 4; f++) {
    const fila: Celda[] = [];
    for (let c = 0; c < 4; c++) {
      const celda = new Celda(f, c);
      celda.esTransitable = true;
      celda.ultimoAvistamiento = ultimoAvistamiento;
      fila.push(celda);
    }
    mapa.push(fila);
  }
  return mapa;
}

function main(): void {
  const fantasma = jugador({ estaVivo: false, estadoVida: 'fantasma' });
  assert(esFantasmaEntidad(fantasma) === true, 'estadoVida fantasma → es fantasma');
  assert(esFantasmaEntidad(jugador()) === false, 'vivo → no es fantasma');
  assert(esFantasmaEntidad(jugador({ tipo: 'Goblin' })) === false, 'un NPC nunca es fantasma');

  assert(prefijoEntidad(jugador()).prefijo === 'player', 'jugador → prefijo player');
  assert(prefijoEntidad(jugador({ tipo: 'Goblin' })).prefijo === 'npc', 'NPC → prefijo npc');
  assert(prefijoEntidad(jugador({ tipo: 'Balrog', clase: undefined })).clase === 'balrog', 'sin clase, la del NPC es su tipo en minúsculas');
  assert(prefijoEntidad(jugador({ clase: undefined })).clase === 'guerrero', 'sin clase ni tipo → guerrero');

  const idleFantasma = resolverClaveSprite(fantasma, (k) => k === 'player_guerrero_idle');
  assert(idleFantasma.clave === 'player_guerrero_idle', 'fantasma usa el idle aunque esté muerto');
  assert(idleFantasma.esFantasma === true, 'el resultado informa de esFantasma');

  const exacto = resolverClaveSprite(jugador({ estadoActual: 'walking', frameActual: 3 }), () => true);
  assert(exacto.clave === 'player_guerrero_walking_3', 'vivo con frame exacto usa estado_frame');

  const sinFrame = resolverClaveSprite(
    jugador({ estadoActual: 'walking', frameActual: 3 }),
    (k) => k === 'player_guerrero_idle',
  );
  assert(sinFrame.clave === 'player_guerrero_idle', 'sin frame exacto cae a idle');

  const base = resolverClaveSprite(
    jugador({ estadoActual: 'walking', frameActual: 3 }),
    (k) => k === 'player_guerrero_walking',
  );
  assert(base.clave === 'player_guerrero_walking', 'sin frame ni idle cae al estado base');

  const muerto = resolverClaveSprite(jugador({ estaVivo: false }), (k) => k === 'player_guerrero_fallen');
  assert(muerto.clave === 'player_guerrero_fallen', 'muerto usa fallen');

  const muertoSinArte = resolverClaveSprite(jugador({ estaVivo: false }), () => false);
  assert(muertoSinArte.clave === null, 'muerto sin arte → null (tumba geométrica)');

  const npc = resolverClaveSprite(jugador({ tipo: 'Goblin', clase: undefined, estadoActual: 'walking', frameActual: 1 }), () => true);
  assert(npc.clave === 'npc_goblin_walking_1', 'NPC resuelve con prefijo npc');

  assert(alphaDeEntidad(true) === 0.45, 'fantasma al 45 % de opacidad');
  assert(alphaDeEntidad(false) === 1, 'entidad normal opaca');

  const cerca = jugador({ visualFila: 1, visualColumna: 1 });
  assert(esEntidadVisible(cerca, OFFSET, CONFIG, mapaCon(1000), 1500) === true, 'celda vista hace poco → visible');
  assert(esEntidadVisible(cerca, OFFSET, CONFIG, mapaCon(0), 1500) === false, 'celda nunca vista → invisible');
  assert(esEntidadVisible(cerca, OFFSET, CONFIG, mapaCon(1000), 50000) === false, 'celda vista hace mucho → invisible');
  assert(
    esEntidadVisible(cerca, OFFSET, { ...CONFIG, vistaDebugActivada: true }, mapaCon(0), 50000) === true,
    'modo debug ignora la niebla',
  );

  const lejos = jugador({ visualFila: 40, visualColumna: 40 });
  assert(esEntidadVisible(lejos, OFFSET, CONFIG, mapaCon(1000), 1500) === false, 'fuera de la vista → invisible');

  console.log(`${ok}/${total} ok`);
}

main();
