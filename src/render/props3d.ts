/**
 * Geometría de los props (cofres, salida, portales, puertas, árboles, rocas).
 *
 * Se fusionan en dos mallas por nodo: sólidos (Lambert, con sombra) y brillos
 * (Basic). Un par de draw calls para todo el escenario decorativo.
 */
import * as THREE from 'three';
import type { Prop } from './props';

const COLOR = {
  madera: 0x6b4a2b,
  maderaClara: 0x7d5834,
  hierro: 0x3c4048,
  oro: 0xd4af37,
  tronco: 0x5b3d22,
  copa: 0x3f7a3a,
  copaOscura: 0x2f5c2d,
  roca: 0x5a5f66,
  puerta: 0x4e331c,
  salida: 0x2bff9a,
  portal: 0xb07cff,
};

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

  geometria(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.posiciones, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normales, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colores, 3));
    g.computeBoundingSphere();
    return g;
  }

  indicesDeCelda(): Int32Array {
    return new Int32Array(this.celdas);
  }

  get vacio(): boolean {
    return this.posiciones.length === 0;
  }
}

function trasladar(x: number, y: number, z: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(x, y, z);
}

function escalar(x: number, y: number, z: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeScale(x, y, z);
}

function arbol(acc: Acumulador, x: number, z: number, variante: number, celda: number): void {
  const alto = 0.8 + variante * 0.5;
  const tronco = new THREE.CylinderGeometry(0.08, 0.12, 0.55 * alto, 5);
  acc.agregar(tronco, COLOR.tronco, trasladar(x, 0.27 * alto, z), celda);
  const copa = new THREE.ConeGeometry(0.42 * (0.85 + variante * 0.3), 1.05 * alto, 6);
  acc.agregar(copa, variante > 0.5 ? COLOR.copa : COLOR.copaOscura, trasladar(x, 0.55 * alto + 0.5 * alto, z), celda);
}

function roca(acc: Acumulador, x: number, z: number, variante: number, celda: number): void {
  const geo = new THREE.IcosahedronGeometry(0.3 + variante * 0.12, 0);
  const m = new THREE.Matrix4().makeTranslation(x, 0.2, z).multiply(escalar(1, 0.7, 1));
  acc.agregar(geo, COLOR.roca, m, celda);
}

function cofre(acc: Acumulador, x: number, z: number, abierto: boolean, celda: number): void {
  const cuerpo = new THREE.BoxGeometry(0.72, 0.42, 0.5);
  acc.agregar(cuerpo, COLOR.madera, trasladar(x, 0.21, z), celda);
  const banda = new THREE.BoxGeometry(0.76, 0.08, 0.54);
  acc.agregar(banda, COLOR.oro, trasladar(x, 0.33, z), celda);
  if (!abierto) {
    const tapa = new THREE.BoxGeometry(0.74, 0.14, 0.52);
    acc.agregar(tapa, COLOR.maderaClara, trasladar(x, 0.49, z), celda);
  } else {
    // Tapa abierta: inclinada hacia atrás.
    const tapa = new THREE.BoxGeometry(0.74, 0.12, 0.52);
    const m = new THREE.Matrix4()
      .makeTranslation(x, 0.5, z - 0.3)
      .multiply(new THREE.Matrix4().makeRotationX(-1.1))
      .multiply(trasladar(0, 0.03, 0.24));
    acc.agregar(tapa, COLOR.maderaClara, m, celda);
  }
  const cerradura = new THREE.BoxGeometry(0.1, 0.12, 0.06);
  acc.agregar(cerradura, COLOR.hierro, trasladar(x, 0.3, z + 0.26), celda);
}

function puerta(acc: Acumulador, x: number, z: number, celda: number): void {
  const hoja = new THREE.BoxGeometry(0.9, 0.95, 0.12);
  acc.agregar(hoja, COLOR.puerta, trasladar(x, 0.48, z), celda);
}

export interface MallaProps {
  solidos: THREE.BufferGeometry | null;
  brillos: THREE.BufferGeometry | null;
  celdasSolidos: Int32Array;
  celdasBrillos: Int32Array;
  props: number;
}

export function construirProps(props: Prop[], columnas: number): MallaProps {
  const solidos = new Acumulador();
  const brillos = new Acumulador();

  for (const prop of props) {
    const x = prop.columna + 0.5;
    const z = prop.fila + 0.5;
    const celda = prop.fila * columnas + prop.columna;
    switch (prop.tipo) {
      case 'cofre':
        cofre(solidos, x, z, !!prop.abierto, celda);
        break;
      case 'arbol':
        arbol(solidos, x, z, prop.variante, celda);
        break;
      case 'roca':
        roca(solidos, x, z, prop.variante, celda);
        break;
      case 'puerta':
        puerta(solidos, x, z, celda);
        break;
      case 'salida': {
        const anillo = new THREE.TorusGeometry(0.34, 0.06, 6, 16);
        const m = new THREE.Matrix4()
          .makeTranslation(x, 0.08, z)
          .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
        brillos.agregar(anillo, COLOR.salida, m, celda);
        break;
      }
      case 'portal': {
        const anillo = new THREE.TorusGeometry(0.3, 0.06, 6, 16);
        const m = new THREE.Matrix4().makeTranslation(x, 0.75, z);
        brillos.agregar(anillo, COLOR.portal, m, celda);
        break;
      }
    }
  }

  return {
    solidos: solidos.vacio ? null : solidos.geometria(),
    brillos: brillos.vacio ? null : brillos.geometria(),
    celdasSolidos: solidos.indicesDeCelda(),
    celdasBrillos: brillos.indicesDeCelda(),
    props: props.length,
  };
}
