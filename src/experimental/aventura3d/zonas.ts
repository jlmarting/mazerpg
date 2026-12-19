/**
 * Identidad visual de las cuatro zonas del laberinto: materiales, niebla, luz
 * y props. La colocación es determinista por semilla para que la misma semilla
 * dé el mismo laberinto y la misma decoración.
 */
import { mulberry32 } from '../../world/generation';
import type { Laberinto, ZonaId } from './laberinto';

export type TexturaZona = 'ladrillo' | 'piedra' | 'madera' | 'yeso';

export interface EstiloZona {
  id: ZonaId;
  nombre: string;
  pared: {
    color: number;
    roughness: number;
    metalness: number;
    textura: TexturaZona;
  };
  suelo: { color: number; roughness: number };
  niebla: { color: number; densidad: number };
  luz: { ambiente: number; hemisferio: number; punto: number };
  props: readonly string[];
}

export type Lado = 'n' | 's' | 'e' | 'o';

export interface PropColocado {
  fila: number;
  columna: number;
  tipo: string;
  lado: Lado;
}

/** Props que emiten luz (se usan para el presupuesto de 8 antorchas). */
export const TIPOS_LUMINOSOS: ReadonlySet<string> = new Set(['vela', 'brasas', 'hongo']);

export const ESTILOS: readonly EstiloZona[] = [
  {
    id: 0,
    nombre: 'Cripta',
    pared: { color: 0x8a95a3, roughness: 0.94, metalness: 0.02, textura: 'piedra' },
    suelo: { color: 0x3b4048, roughness: 0.97 },
    niebla: { color: 0x1a2430, densidad: 0.045 },
    luz: { ambiente: 0.4, hemisferio: 0.78, punto: 6 },
    props: ['pilar', 'nicho', 'vela'],
  },
  {
    id: 1,
    nombre: 'Forja',
    pared: { color: 0x9a5a42, roughness: 0.9, metalness: 0.06, textura: 'ladrillo' },
    suelo: { color: 0x4a2c22, roughness: 0.95 },
    niebla: { color: 0x2a1610, densidad: 0.05 },
    luz: { ambiente: 0.36, hemisferio: 0.64, punto: 8 },
    props: ['barril', 'brasas'],
  },
  {
    id: 2,
    nombre: 'Cloaca',
    pared: { color: 0x5d6f56, roughness: 0.88, metalness: 0.03, textura: 'piedra' },
    suelo: { color: 0x2f3a2e, roughness: 0.99 },
    niebla: { color: 0x15251a, densidad: 0.06 },
    luz: { ambiente: 0.34, hemisferio: 0.58, punto: 4 },
    props: ['canalon', 'hongo'],
  },
  {
    id: 3,
    nombre: 'Biblioteca',
    pared: { color: 0x8a6a46, roughness: 0.92, metalness: 0.02, textura: 'madera' },
    suelo: { color: 0x3d3026, roughness: 0.94 },
    niebla: { color: 0x2a2116, densidad: 0.035 },
    luz: { ambiente: 0.42, hemisferio: 0.74, punto: 5 },
    props: ['estanteria', 'vela'],
  },
];

const LADOS: ReadonlyArray<{ df: number; dc: number; lado: Lado }> = [
  { df: -1, dc: 0, lado: 'n' },
  { df: 1, dc: 0, lado: 's' },
  { df: 0, dc: -1, lado: 'o' },
  { df: 0, dc: 1, lado: 'e' },
];

function transitable(lab: Laberinto, fila: number, columna: number): boolean {
  if (fila < 0 || columna < 0 || fila >= lab.filas || columna >= lab.columnas) return false;
  return lab.celdas[fila][columna].esTransitable;
}

/** Baraja determinista (Fisher-Yates con mulberry32). */
function barajar<T>(valores: T[], rng: () => number): T[] {
  const copia = [...valores];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

export function propsDeZona(lab: Laberinto, zona: ZonaId): PropColocado[] {
  const estilo = ESTILOS[zona] ?? ESTILOS[0];
  const rng = mulberry32(lab.semilla ^ ((zona + 1) * 0x9e3779b1));

  const candidatos: PropColocado[] = [];
  for (let f = 0; f < lab.filas; f++) {
    for (let c = 0; c < lab.columnas; c++) {
      if (lab.celdas[f][c].esTransitable) continue;
      if (lab.zonas[f][c] !== zona) continue;
      // La entrada y la salida se dejan limpias: ni una vela en la cara.
      const cercaEntrada = Math.hypot(c - lab.entrada.columna, f - lab.entrada.fila) < 2.6;
      const cercaSalida = Math.hypot(c - lab.salida.columna, f - lab.salida.fila) < 2.2;
      if (cercaEntrada || cercaSalida) continue;
      const abierto = LADOS.find((l) => transitable(lab, f + l.df, c + l.dc));
      if (!abierto) continue;
      candidatos.push({ fila: f, columna: c, tipo: '', lado: abierto.lado });
    }
  }

  const ordenados = barajar(candidatos, rng);
  const cuantos = Math.max(1, Math.round(ordenados.length * 0.22));
  const elegidos = ordenados.slice(0, cuantos).map((p, i) => ({
    ...p,
    tipo: estilo.props[i % estilo.props.length],
  }));

  elegidos.sort((a, b) => (a.fila - b.fila) || (a.columna - b.columna));
  return elegidos;
}

/** Las `max` antorchas más cercanas al jugador (pool de luces del render). */
export function lucesCercanas(
  lab: Laberinto,
  pos: { x: number; z: number },
  max = 8,
): PropColocado[] {
  const todas: PropColocado[] = [];
  for (const estilo of ESTILOS) {
    for (const prop of propsDeZona(lab, estilo.id)) {
      if (TIPOS_LUMINOSOS.has(prop.tipo)) todas.push(prop);
    }
  }
  todas.sort((a, b) => {
    const da = Math.hypot(a.columna + 0.5 - pos.x, a.fila + 0.5 - pos.z);
    const db = Math.hypot(b.columna + 0.5 - pos.x, b.fila + 0.5 - pos.z);
    return da - db;
  });
  return todas.slice(0, Math.max(0, Math.floor(max)));
}
