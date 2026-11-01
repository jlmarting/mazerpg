import { construirSnapshot, direccionATecla, distanciaManhattan, accionesDisponibles, mapaCompacto } from './snapshot';

declare const process: { exit(codigo: number): void };

let fallos = 0;
function assert(cond: boolean, msg: string): void {
  if (!cond) { console.error(`FALLO ${msg}`); fallos++; } else console.log(`PASS ${msg}`);
}
function igual(a: unknown, b: unknown, msg: string): void {
  assert(JSON.stringify(a) === JSON.stringify(b), `${msg} (esperado ${JSON.stringify(b)}, recibido ${JSON.stringify(a)})`);
}

const muroVacio = () => ({ superior: false, inferior: false, izquierdo: false, derecho: false });
const mapa = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ({ muros: muroVacio(), esTransitable: true })));
mapa[2][2].muros.superior = true;

const protagonista: any = {
  nombre: 'Hermes', clase: 'guerrero', fila: 2, columna: 2,
  vidaActual: 8, vidaMaxima: 10, fuerza: 5, agilidad: 4, inteligencia: 3,
  puntosExperiencia: 20, personajeCreado: true,
  inventario: { pocion_vida: 2, flecha: 20 },
  bulto: ['daga'],
  equipo: { mano_derecha: 'daga' },
  peso: () => 7.5,
  capacidadMaxima: () => 40,
  penalizacion: () => ({ ataque: 0, defensa: 0, movimiento: 0 }),
};

const game: any = {
  network: { idLocal: 'L123', idPartidaActual: 'sala-7' },
  esHost: false,
  modoMultijugador: 'manual',
  partidaIdDesdeUrl: null,
  gestorMundo: { nodoActivoId: 'nodo-1' },
  motorIniciado: true,
  juegoTerminado: false,
  mundoSincronizado: true,
  protagonista,
  mapaLaberinto: mapa,
  listaDeEnemigos: [
    { id: 1, tipo: 'Goblin', nombre: 'Goblin', fila: 2, columna: 3, vidaActual: 5, vidaMaxima: 5, estaVivo: true, enCombateCon: protagonista },
    { id: 2, tipo: 'Orco', nombre: 'Orco', fila: 4, columna: 4, vidaActual: 0, vidaMaxima: 9, estaVivo: false, enCombateCon: null },
  ],
  dropsSuelo: [{ f: 1, c: 2, id: 'pocion_vida', cantidad: 2 }],
  housing: { hayCasaGuardada: () => true },
  keybinds: { whirlwind: '1', fireball: '2', freeze: '3', bow: '4', create_food: '5', radar: '6', equipo: 'e' },
  registroAgente: { snapshot: () => [{ seq: 1, t: 1000, tipo: 'combate', datos: { dano: 3 } }] },
};

const snap: any = construirSnapshot(game);
igual(snap.version, 1, 'versión 1');
igual(snap.sesion.idLocal, 'L123', 'sesion.idLocal');
igual(snap.sesion.modo, 'manual', 'sesion.modo');
igual(snap.sesion.partidaId, 'sala-7', 'sesion.partidaId desde la red');
igual(snap.sesion.nodoActivoId, 'nodo-1', 'sesion.nodoActivoId');
igual(snap.sesion.motorIniciado, true, 'sesion.motorIniciado');
igual(snap.personaje.nombre, 'Hermes', 'personaje.nombre');
igual([snap.personaje.fila, snap.personaje.columna], [2, 2], 'personaje posición');
igual(snap.personaje.vidaActual, 8, 'personaje vida');
igual(snap.entorno.enemigos.length, 1, 'solo enemigos vivos');
igual(snap.entorno.enemigos[0].tipo, 'Goblin', 'enemigo tipo');
igual(snap.entorno.enemigos[0].distancia, 1, 'enemigo distancia Manhattan');
igual(snap.entorno.enemigos[0].enCombate, true, 'enemigo en combate');
igual(snap.entorno.drops.length, 1, 'drops en el suelo');
igual(snap.entorno.drops[0].distancia, 1, 'drop distancia');
igual(snap.entorno.mapa.filas, 5, 'mapa filas');
igual(snap.entorno.mapa.columnas, 5, 'mapa columnas');
igual(snap.entorno.mapa.celda.muros.superior, true, 'celda muros');
igual(snap.entorno.mapa.celda.transitable, true, 'celda transitable');
igual(snap.entorno.casa.existe, true, 'casa existe');
igual(snap.inventario.mochila.pocion_vida, 2, 'mochila');
igual(snap.inventario.bulto, ['daga'], 'bulto');
igual(snap.inventario.peso, 7.5, 'peso');
igual(snap.inventario.capacidad, 40, 'capacidad');
igual(snap.habilidades.length, 7, 'siete habilidades');
const fireball = snap.habilidades.find((h: any) => h.accion === 'fireball');
igual(fireball?.tecla, '2', 'tecla de fireball');
igual(snap.eventos, [{ seq: 1, t: 1000, tipo: 'combate', datos: { dano: 3 } }], 'eventos del registro');

igual(direccionATecla('arriba'), 'ArrowUp', 'dirección arriba');
igual(direccionATecla('w'), 'ArrowUp', 'dirección w');
igual(direccionATecla('Norte'), 'ArrowUp', 'dirección Norte');
igual(direccionATecla('up'), 'ArrowUp', 'dirección up');
igual(direccionATecla('abajo'), 'ArrowDown', 'dirección abajo');
igual(direccionATecla('s'), 'ArrowDown', 'dirección s');
igual(direccionATecla('izquierda'), 'ArrowLeft', 'dirección izquierda');
igual(direccionATecla('a'), 'ArrowLeft', 'dirección a');
igual(direccionATecla('derecha'), 'ArrowRight', 'dirección derecha');
igual(direccionATecla('d'), 'ArrowRight', 'dirección d');
igual(direccionATecla('diagonal'), null, 'dirección inválida');
igual(direccionATecla(undefined as any), null, 'dirección ausente');

igual(distanciaManhattan(1, 1, 3, 2), 3, 'distancia Manhattan');
igual(accionesDisponibles(game.keybinds), [
  { accion: 'whirlwind', tecla: '1' },
  { accion: 'fireball', tecla: '2' },
  { accion: 'freeze', tecla: '3' },
  { accion: 'bow', tecla: '4' },
  { accion: 'create_food', tecla: '5' },
  { accion: 'radar', tecla: '6' },
  { accion: 'equipo', tecla: 'e' },
], 'acciones disponibles en orden');

const gameUrl: any = { ...game, network: { idLocal: 'L124', idPartidaActual: null }, partidaIdDesdeUrl: 'sala-url' };
igual(construirSnapshot(gameUrl).sesion.partidaId, 'sala-url', 'sesion.partidaId desde la URL si la red no tiene id');

const mp = mapaCompacto(game);
igual([mp.filas, mp.columnas], [5, 5], 'mapa compacto dimensiones');
igual(mp.celdas[2][2], 16 + 1, 'bitmask: transitable + muro superior');
igual(mp.celdas[0][0], 16, 'bitmask: celda libre');
mapa[1][1].esTransitable = false;
igual(mapaCompacto(game).celdas[1][1], 0, 'bitmask: celda no transitable');
mapa[1][1].esTransitable = true;

console.log(fallos === 0 ? '\nsnapshot OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
