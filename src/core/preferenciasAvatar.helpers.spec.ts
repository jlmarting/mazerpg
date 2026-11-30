import { verCustom, setVerCustom, ocultos, estaOculto, ocultar, reportar, reportesAvatar } from './preferenciasAvatar';

/**
 * T3 (ronda 20261130a) — preferencias de avatares: default off, persistencia,
 * ocultar sin duplicados y reporte local.
 */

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

const memoria = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => memoria.get(k) ?? null,
  setItem: (k: string, v: string) => { memoria.set(k, String(v)); },
  removeItem: (k: string) => { memoria.delete(k); },
  clear: () => { memoria.clear(); },
  key: (i: number) => [...memoria.keys()][i] ?? null,
  get length() { return memoria.size; },
} as Storage;

function main(): void {
  memoria.clear();
  assert(verCustom() === false, 'el opt-in empieza desactivado');
  setVerCustom(true);
  assert(verCustom() === true, 'el opt-in se persiste');
  setVerCustom(false);
  assert(verCustom() === false, 'el opt-in se puede desactivar');

  assert(ocultos().size === 0, 'sin ocultos al empezar');
  ocultar('p1');
  ocultar('p1');
  assert(ocultos().size === 1 && estaOculto('p1'), 'ocultar no duplica');
  ocultar('p2');
  assert(ocultos().size === 2, 'ocultar añade otro id');

  memoria.set('mazerpg.avataresOcultos', '{basura');
  assert(ocultos().size === 0, 'lista corrupta cae a vacío');

  memoria.clear();
  reportar('p3', 'sala-1');
  assert(estaOculto('p3'), 'reportar oculta al jugador');
  const r = reportesAvatar();
  assert(r.length === 1 && r[0].id === 'p3' && r[0].sala === 'sala-1', 'reportar deja constancia local');

  console.log(`\n${ok}/${total} asserts de preferencias en verde`);
}

main();
