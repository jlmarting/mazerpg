import {
  CLAVE_NIEBLA,
  NIEBLA_DEFECTO,
  guardarAjustesNiebla,
  leerAjustesNiebla,
  normalizarAjustesNiebla,
  opacidadNiebla3D,
  type AjustesNiebla,
} from './niebla';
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

function mem(inicial: Record<string, string> = {}) {
  const datos = { ...inicial };
  return {
    datos,
    getItem: (clave: string) => (clave in datos ? datos[clave] : null),
    setItem: (clave: string, valor: string) => { datos[clave] = valor; },
  };
}

function celda(extra: Partial<Celda> = {}): Celda {
  const c = new Celda(0, 0);
  c.esTransitable = true;
  Object.assign(c, extra);
  return c;
}

function main(): void {
  const ajustes = { noVisto: 1, recordado: 0.55, suave: true };

  assert(opacidadNiebla3D(celda(), 1000, 1000, 'dungeon', ajustes) === 1, 'nunca vista → noVisto');
  assert(opacidadNiebla3D(celda({ visitada: true }), 1000, 1000, 'dungeon', ajustes) === 0.55, 'explorada y sin marca → recordado');

  const vista = celda({ ultimoAvistamiento: 1000 });
  assert(opacidadNiebla3D(vista, 1020, 1000, 'dungeon', ajustes) === 0, 'vista ahora (<50 ms) → limpia');
  assert(Math.abs(opacidadNiebla3D(vista, 1500, 1000, 'dungeon', ajustes) - 0.275) < 1e-9, 'a mitad de fade → mitad de recordado');
  assert(Math.abs(opacidadNiebla3D(vista, 5000, 1000, 'dungeon', ajustes) - 0.55) < 1e-9, 'pasado el fade → recordado, no negro');

  assert(opacidadNiebla3D(vista, 5000, 1000, 'exterior', ajustes) === 0, 'el exterior no tiene niebla');

  const translucida = { noVisto: 0.85, recordado: 0.7, suave: true };
  assert(opacidadNiebla3D(celda(), 1000, 1000, 'dungeon', translucida) === 0.85, 'modelo translúcido: no visto 0,85');
  assert(opacidadNiebla3D(celda({ visitada: true }), 1000, 1000, 'dungeon', translucida) === 0.7, 'modelo translúcido: recordado 0,7');

  const antorcha = { noVisto: 1, recordado: 1, suave: false };
  assert(opacidadNiebla3D(vista, 5000, 1000, 'dungeon', antorcha) === 1, 'recordado 1,0 reproduce el modelo antorcha');

  const normal = normalizarAjustesNiebla({ noVisto: 2, recordado: -1, suave: false });
  assert(normal.noVisto === 1, 'normaliza noVisto a [0,1]');
  assert(normal.recordado === 0, 'normaliza recordado a [0,1]');
  assert(normal.suave === false, 'respeta el booleano de suavizado');

  const basura = normalizarAjustesNiebla({ noVisto: NaN, recordado: 'x' as unknown as number, suave: undefined });
  assert(basura.noVisto === NIEBLA_DEFECTO.noVisto, 'noVisto inválido → defecto');
  assert(basura.recordado === NIEBLA_DEFECTO.recordado, 'recordado inválido → defecto');
  assert(basura.suave === NIEBLA_DEFECTO.suave, 'suave inválido → defecto');

  const vacio = leerAjustesNiebla(null);
  assert(JSON.stringify(vacio) === JSON.stringify(NIEBLA_DEFECTO), 'sin almacén → defecto');

  const almacen = mem();
  guardarAjustesNiebla(almacen, { noVisto: 0.9, recordado: 0.4, suave: false });
  const leido = leerAjustesNiebla(almacen);
  assert(leido.noVisto === 0.9 && leido.recordado === 0.4 && leido.suave === false, 'persistencia redonda');

  const corrupto = mem({ [CLAVE_NIEBLA]: '{no-json' });
  assert(JSON.stringify(leerAjustesNiebla(corrupto)) === JSON.stringify(NIEBLA_DEFECTO), 'JSON corrupto → defecto');

  const fueraRango = mem({ [CLAVE_NIEBLA]: JSON.stringify({ noVisto: 5, recordado: -3 }) });
  const corregido: AjustesNiebla = leerAjustesNiebla(fueraRango);
  assert(corregido.noVisto === 1 && corregido.recordado === 0, 'valores fuera de rango se acotan al leer');

  console.log(`${ok}/${total} ok`);
}

main();
