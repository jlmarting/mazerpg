import { debeRotular } from './rotulos3d';
import type { IEntidadRPG } from '../types';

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

function entidad(extra: Partial<IEntidadRPG>): IEntidadRPG {
  return {
    fila: 0, columna: 0, visualFila: 0, visualColumna: 0,
    nombre: 'Ana', fuerza: 1, agilidad: 1, inteligencia: 1,
    vidaActual: 10, vidaMaxima: 10, estaVivo: true, estadoVida: 'vivo',
    estaCaminando: false, enCombateCon: null, puntosExperiencia: 0,
    inmunidadHasta: 0, bubbleChat: null, estadoActual: 'idle', frameActual: 0,
    ...extra,
  } as unknown as IEntidadRPG;
}

function main(): void {
  const remotro = entidad({ nombre: 'Ana' });
  const enemigo = entidad({ nombre: 'Goblin', tipo: 'Goblin' });
  const fantasma = entidad({ nombre: 'Bea', estadoVida: 'fantasma' });

  assert(debeRotular(remotro, false), 'jugador remoto: se rotula');
  assert(!debeRotular(remotro, true), 'jugador local: no se rotula');
  assert(!debeRotular(enemigo, false), 'enemigo: no se rotula');
  assert(debeRotular(fantasma, false), 'fantasma remoto: se rotula');
  assert(!debeRotular(fantasma, true), 'fantasma local: no se rotula');
  assert(debeRotular(entidad({ nombre: 'Carla', clase: 'explorador' }), false), 'otra clase remota: se rotula');

  console.log(`${ok}/${total} ok`);
}

main();
