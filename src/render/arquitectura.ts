/**
 * Arquitectura procedural del 3D: pilares en esquinas, arcos en pasillos de
 * una celda y antorchas en los muros. Todo determinista por nodo y fusionado
 * en dos mallas (piedra y brillos) + posiciones de luz.
 */
import * as THREE from 'three';
import type { Celda } from '../world/Celda';
import { ALTO_MURO, esCeldaMuro } from './escenaNodo';

export type Lado = 'n' | 's' | 'e' | 'o';

export interface Pilar {
  fila: number;
  columna: number;
}

export interface Arco {
  fila: number;
  columna: number;
  orientacion: 'ns' | 'eo';
}

export interface Antorcha {
  fila: number;
  columna: number;
  lado: Lado;
  /** Posición de la llama en coordenadas locales del nodo. */
  x: number;
  y: number;
  z: number;
}

export interface Arquitectura {
  pilares: Pilar[];
  arcos: Arco[];
  antorchas: Antorcha[];
}

function hash(fila: number, columna: number, semilla: number): number {
  let h = (fila * 73856093) ^ (columna * 19349663) ^ (semilla * 83492791);
  h = Math.abs(h);
  return (h % 1000) / 1000;
}

const COLOR_PIEDRA = 0x9aa0a8;
const COLOR_HIERRO = 0x2f3238;
const COLOR_LLAMA = 0xffb347;

class Acumulador {
  posiciones: number[] = [];
  normales: number[] = [];
  colores: number[] = [];
  celdas: number[] = [];

  agregar(geometria: THREE.BufferGeometry, color: number, matriz: THREE.Matrix4, celda: number): void {
    const copia = geometria.index ? geometria.toNonIndexed() : geometria.clone();
    copia.applyMatrix4(matriz);
    const pos = copia.getAttribute('position');
    const nor = copia.getAttribute('normal');
    const c = new THREE.Color(color);
    for (let i = 0; i < pos.count; i++) {
      this.posiciones.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.normales.push(nor ? nor.getX(i) : 0, nor ? nor.getY(i) : 1, nor ? nor.getZ(i) : 0);
      this.colores.push(c.r, c.g, c.b);
      this.celdas.push(celda);
    }
    copia.dispose();
    if (copia !== geometria) geometria.dispose();
  }

  geometria(): THREE.BufferGeometry | null {
    if (this.posiciones.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.posiciones, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normales, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colores, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function trasladar(x: number, y: number, z: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(x, y, z);
}

/**
 * Detecta los elementos. `incluir` es la condición de suelo (la misma del
 * renderer); fuera del mapa cuenta como muro.
 */
export function detectarArquitectura(
  celdas: Celda[][],
  filas: number,
  columnas: number,
  incluir: (fila: number, columna: number) => boolean,
  semilla: number,
): Arquitectura {
  const pilares: Pilar[] = [];
  const arcos: Arco[] = [];
  const antorchas: Antorcha[] = [];

  const esSuelo = (f: number, c: number): boolean => {
    if (f < 0 || c < 0 || f >= filas || c >= columnas) return false;
    return incluir(f, c);
  };
  const esMuro = (f: number, c: number): boolean => {
    if (f < 0 || c < 0 || f >= filas || c >= columnas) return true;
    const celda = celdas[f]?.[c];
    return !!celda && esCeldaMuro(celda);
  };

  // Pilares en esquinas: vértices con exactamente dos muros adyacentes.
  for (let f = 0; f <= filas; f++) {
    for (let c = 0; c <= columnas; c++) {
      const muros = [
        esMuro(f - 1, c - 1), // NO
        esMuro(f - 1, c), // NE
        esMuro(f, c - 1), // SO
        esMuro(f, c), // SE
      ];
      const total = muros.filter(Boolean).length;
      if (total !== 2) continue;
      const adyacentes =
        (muros[0] && muros[1]) || (muros[0] && muros[2]) ||
        (muros[3] && muros[1]) || (muros[3] && muros[2]);
      if (!adyacentes) continue;
      if (hash(f, c, semilla) < 0.45) continue; // no en todas las esquinas
      pilares.push({ fila: f, columna: c });
    }
  }

  // Arcos en pasillos de una celda (muros a ambos lados y suelo en el eje).
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (!esSuelo(f, c)) continue;
      const norte = esMuro(f - 1, c);
      const sur = esMuro(f + 1, c);
      const este = esMuro(f, c + 1);
      const oeste = esMuro(f, c - 1);
      let orientacion: 'ns' | 'eo' | null = null;
      if (norte && sur && !este && !oeste) orientacion = 'eo'; // pasillo este-oeste
      else if (este && oeste && !norte && !sur) orientacion = 'ns'; // pasillo norte-sur
      if (!orientacion) continue;
      if (hash(f + 7, c + 3, semilla) > 0.14) continue;
      arcos.push({ fila: f, columna: c, orientacion });
    }
  }

  // Antorchas: en muros que tocan suelo, una de cada ~7.
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (!esMuro(f, c) || esSuelo(f, c)) continue;
      const lados: Lado[] = [];
      if (esSuelo(f - 1, c)) lados.push('n');
      if (esSuelo(f + 1, c)) lados.push('s');
      if (esSuelo(f, c - 1)) lados.push('o');
      if (esSuelo(f, c + 1)) lados.push('e');
      if (lados.length === 0) continue;
      if (hash(f + 13, c + 29, semilla) > 0.16) continue;
      const lado = lados[Math.floor(hash(c, f, semilla) * lados.length) % lados.length];
      const x = c + 0.5 + (lado === 'o' ? -0.48 : lado === 'e' ? 0.48 : 0);
      const z = f + 0.5 + (lado === 'n' ? -0.48 : lado === 's' ? 0.48 : 0);
      antorchas.push({ fila: f, columna: c, lado, x, y: 0.62, z });
    }
  }

  return { pilares, arcos, antorchas };
}

export interface MallaArquitectura {
  solidos: THREE.BufferGeometry | null;
  brillos: THREE.BufferGeometry | null;
  celdasSolidos: Int32Array;
  celdasBrillos: Int32Array;
  luces: THREE.Vector3[];
}

export function construirArquitectura(arq: Arquitectura, filas: number, columnas: number): MallaArquitectura {
  const solidos = new Acumulador();
  const brillos = new Acumulador();
  const luces: THREE.Vector3[] = [];

  for (const pilar of arq.pilares) {
    const x = pilar.columna;
    const z = pilar.fila;
    const celda = Math.max(0, Math.min(pilar.fila, filas - 1)) * columnas + Math.max(0, Math.min(pilar.columna, columnas - 1));
    const fuste = new THREE.CylinderGeometry(0.12, 0.14, ALTO_MURO, 6);
    solidos.agregar(fuste, COLOR_PIEDRA, trasladar(x, ALTO_MURO / 2, z), celda);
    const capitel = new THREE.BoxGeometry(0.32, 0.08, 0.32);
    solidos.agregar(capitel, COLOR_PIEDRA, trasladar(x, ALTO_MURO + 0.02, z), celda);
    const basa = new THREE.BoxGeometry(0.3, 0.06, 0.3);
    solidos.agregar(basa, COLOR_PIEDRA, trasladar(x, 0.03, z), celda);
  }

  for (const arco of arq.arcos) {
    const x = arco.columna + 0.5;
    const z = arco.fila + 0.5;
    const celda = arco.fila * columnas + arco.columna;
    const jamba = new THREE.BoxGeometry(0.16, 0.72, 0.16);
    const dintel = new THREE.BoxGeometry(
      arco.orientacion === 'eo' ? 0.16 : 0.9,
      0.14,
      arco.orientacion === 'eo' ? 0.9 : 0.16,
    );
    if (arco.orientacion === 'eo') {
      solidos.agregar(jamba, COLOR_PIEDRA, trasladar(x, 0.36, arco.fila + 0.12), celda);
      solidos.agregar(jamba.clone(), COLOR_PIEDRA, trasladar(x, 0.36, arco.fila + 0.88), celda);
      solidos.agregar(dintel, COLOR_PIEDRA, trasladar(x, 0.79, z), celda);
    } else {
      solidos.agregar(jamba, COLOR_PIEDRA, trasladar(arco.columna + 0.12, 0.36, z), celda);
      solidos.agregar(jamba.clone(), COLOR_PIEDRA, trasladar(arco.columna + 0.88, 0.36, z), celda);
      solidos.agregar(dintel, COLOR_PIEDRA, trasladar(x, 0.79, z), celda);
    }
  }

  for (const antorcha of arq.antorchas) {
    const celda = antorcha.fila * columnas + antorcha.columna;
    const soporte = new THREE.BoxGeometry(0.07, 0.2, 0.07);
    solidos.agregar(soporte, COLOR_HIERRO, trasladar(antorcha.x, 0.45, antorcha.z), celda);
    const llama = new THREE.SphereGeometry(0.07, 6, 4);
    brillos.agregar(llama, COLOR_LLAMA, trasladar(antorcha.x, antorcha.y, antorcha.z), celda);
    luces.push(new THREE.Vector3(antorcha.x, antorcha.y, antorcha.z));
  }

  return {
    solidos: solidos.geometria(),
    brillos: brillos.geometria(),
    celdasSolidos: new Int32Array(solidos.celdas),
    celdasBrillos: new Int32Array(brillos.celdas),
    luces,
  };
}
