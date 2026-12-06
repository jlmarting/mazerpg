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

const COLOR_MUEBLE = {
  tela: 0xd8d2c4,
  telaOscura: 0xb8b0a0,
  ladrillo: 0x8d5b4c,
  fuego: 0xff9a3c,
  metal: 0x5a5f66,
};

/** Volumen de un mueble de casa; la celda ya es no transitable. */
function mueble(acc: Acumulador, x: number, z: number, clase: string, celda: number): void {
  switch (clase) {
    case 'cama': {
      const colchon = new THREE.BoxGeometry(0.72, 0.26, 0.92);
      acc.agregar(colchon, COLOR_MUEBLE.tela, trasladar(x, 0.2, z), celda);
      const sabanas = new THREE.BoxGeometry(0.74, 0.06, 0.5);
      acc.agregar(sabanas, COLOR_MUEBLE.telaOscura, trasladar(x, 0.36, z + 0.18), celda);
      const cabecero = new THREE.BoxGeometry(0.74, 0.42, 0.1);
      acc.agregar(cabecero, COLOR.madera, trasladar(x, 0.36, z - 0.46), celda);
      break;
    }
    case 'mesa': {
      const tablero = new THREE.BoxGeometry(0.78, 0.08, 0.58);
      acc.agregar(tablero, COLOR.maderaClara, trasladar(x, 0.63, z), celda);
      for (const [dx, dz] of [[-0.32, -0.22], [0.32, -0.22], [-0.32, 0.22], [0.32, 0.22]] as const) {
        const pata = new THREE.BoxGeometry(0.07, 0.6, 0.07);
        acc.agregar(pata, COLOR.madera, trasladar(x + dx, 0.3, z + dz), celda);
      }
      break;
    }
    case 'silla': {
      const asiento = new THREE.BoxGeometry(0.4, 0.07, 0.4);
      acc.agregar(asiento, COLOR.maderaClara, trasladar(x, 0.44, z), celda);
      const respaldo = new THREE.BoxGeometry(0.4, 0.42, 0.07);
      acc.agregar(respaldo, COLOR.maderaClara, trasladar(x, 0.66, z - 0.17), celda);
      for (const [dx, dz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]] as const) {
        const pata = new THREE.BoxGeometry(0.06, 0.44, 0.06);
        acc.agregar(pata, COLOR.madera, trasladar(x + dx, 0.22, z + dz), celda);
      }
      break;
    }
    case 'estante': {
      const cuerpo = new THREE.BoxGeometry(0.72, 1.1, 0.32);
      acc.agregar(cuerpo, COLOR.madera, trasladar(x, 0.55, z), celda);
      for (const y of [0.32, 0.66, 0.98]) {
        const balda = new THREE.BoxGeometry(0.74, 0.05, 0.34);
        acc.agregar(balda, COLOR.maderaClara, trasladar(x, y, z), celda);
      }
      break;
    }
    case 'chimenea': {
      const cuerpo = new THREE.BoxGeometry(0.76, 0.95, 0.42);
      acc.agregar(cuerpo, COLOR_MUEBLE.ladrillo, trasladar(x, 0.47, z), celda);
      const hueco = new THREE.BoxGeometry(0.4, 0.36, 0.06);
      acc.agregar(hueco, 0x1a1410, trasladar(x, 0.3, z + 0.2), celda);
      const llama = new THREE.BoxGeometry(0.16, 0.16, 0.05);
      acc.agregar(llama, COLOR_MUEBLE.fuego, trasladar(x, 0.26, z + 0.23), celda);
      const repisa = new THREE.BoxGeometry(0.86, 0.08, 0.5);
      acc.agregar(repisa, COLOR.madera, trasladar(x, 0.99, z), celda);
      break;
    }
    default: {
      const generico = new THREE.BoxGeometry(0.5, 0.5, 0.5);
      acc.agregar(generico, COLOR.madera, trasladar(x, 0.25, z), celda);
    }
  }
}

/** Fachada de la casa vista desde la parcela: muro, tejado o puerta. */
function fachada(acc: Acumulador, x: number, z: number, clase: string, variante: number, celda: number): void {
  const yeso = 0xcbb894;
  const zocalo = 0xa08a68;
  if (clase === 'tejado') {
    const losa = new THREE.BoxGeometry(1.0, 0.1, 1.0);
    acc.agregar(losa, 0x7a5a44, trasladar(x, 0.9, z), celda);
    const aguas = new THREE.ConeGeometry(0.78, 0.42, 4, 1);
    const m = new THREE.Matrix4()
      .makeTranslation(x, 1.16, z)
      .multiply(new THREE.Matrix4().makeRotationY(Math.PI / 4));
    acc.agregar(aguas, 0x8d4b3a, m, celda);
    const cumbrera = new THREE.BoxGeometry(0.1, 0.06, 1.05);
    acc.agregar(cumbrera, 0x6f3a2d, trasladar(x, 1.38, z), celda);
    return;
  }
  if (clase === 'puerta') {
    const marco = new THREE.BoxGeometry(0.98, 1.05, 0.98);
    acc.agregar(marco, yeso, trasladar(x, 0.52, z), celda);
    const hueco = new THREE.BoxGeometry(0.56, 0.78, 0.12);
    acc.agregar(hueco, 0x2b1d10, trasladar(x, 0.4, z + 0.5), celda);
    const hoja = new THREE.BoxGeometry(0.52, 0.74, 0.08);
    acc.agregar(hoja, 0x6b4423, trasladar(x, 0.38, z + 0.54), celda);
    const tirador = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    acc.agregar(tirador, COLOR.oro, trasladar(x + 0.18, 0.38, z + 0.6), celda);
    const dintel = new THREE.BoxGeometry(0.98, 0.14, 0.3);
    acc.agregar(dintel, zocalo, trasladar(x, 1.0, z + 0.4), celda);
    return;
  }
  // Muro de fachada: caja de yeso con zócalo y leve variación por celda.
  const alto = 0.88 + variante * 0.06;
  const cuerpo = new THREE.BoxGeometry(1.0, alto, 1.0);
  acc.agregar(cuerpo, yeso, trasladar(x, alto / 2, z), celda);
  const base = new THREE.BoxGeometry(1.02, 0.14, 1.02);
  acc.agregar(base, zocalo, trasladar(x, 0.07, z), celda);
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
      case 'mueble':
        mueble(solidos, x, z, prop.clase ?? '', celda);
        break;
      case 'fachada':
        fachada(solidos, x, z, prop.clase ?? 'muro', prop.variante, celda);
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
