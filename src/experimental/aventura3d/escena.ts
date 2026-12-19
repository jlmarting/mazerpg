/**
 * Escena three del laberinto de la aventura.
 *
 * Se apoya en las mallas que ya usa el 3D cenital: `construirSuelo` para el
 * piso y `construirMuros` para la roca. Cada zona se construye aparte para
 * que tenga su propio material; como el laberinto es pequeño (15×15), el
 * coste de ocho mallas es despreciable.
 *
 * Encima de la arquitectura se colocan props deterministas y un pool de ocho
 * luces puntuales que se reasignan a las antorchas más cercanas al jugador.
 *
 * Sin DOM (tests en Node) no se generan texturas de canvas: la geometría y los
 * materiales siguen siendo válidos y la escena se puede inspeccionar.
 */
import * as THREE from 'three';
import { Celda } from '../../world/Celda';
import { construirSuelo, type MallaSuelo } from '../../render/sueloMalla';
import { construirMuros, type ParteMuros } from '../../render/escenaNodo';
import { crearAlbedoLadrillo, crearAlbedoPiedraLisa, crearNormalLadrillo } from '../../render/materiales';
import { esTransitable, type Laberinto, type ZonaId } from './laberinto';
import {
  ESTILOS,
  lucesCercanas,
  propsDeZona,
  type PropColocado,
  type TexturaZona,
} from './zonas';

export const ALTO_MURO_AVENTURA = 1.3;

const HAY_DOM = typeof document !== 'undefined';

export interface Escena {
  raiz: THREE.Group;
  actualizarAmbiente(zona: ZonaId, dt: number): void;
  actualizarLuces(pos: { x: number; z: number }): void;
  disposar(): void;
}

/**
 * Vista de las celdas para construir SOLO los muros de una zona: el resto de
 * celdas sólidas se marcan transitables para que `construirMuros` no las
 * extruya. El suelo se filtra con `incluir`, no con esta vista.
 */
/** Techo plano sobre los pasillos de la zona: cierra la mazmorra y oculta el vacío. */
function techoDeZona(lab: Laberinto, zona: ZonaId): THREE.BufferGeometry {
  const posiciones: number[] = [];
  const normales: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (let f = 0; f < lab.filas; f++) {
    for (let c = 0; c < lab.columnas; c++) {
      if (!lab.celdas[f][c].esTransitable || lab.zonas[f][c] !== zona) continue;
      posiciones.push(
        c, ALTO_MURO_AVENTURA, f,
        c + 1, ALTO_MURO_AVENTURA, f,
        c + 1, ALTO_MURO_AVENTURA, f + 1,
        c, ALTO_MURO_AVENTURA, f + 1,
      );
      for (let i = 0; i < 4; i++) normales.push(0, -1, 0);
      uvs.push(c / 2, f / 2, (c + 1) / 2, f / 2, (c + 1) / 2, (f + 1) / 2, c / 2, (f + 1) / 2);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      base += 4;
    }
  }
  const geometria = new THREE.BufferGeometry();
  geometria.setAttribute('position', new THREE.Float32BufferAttribute(posiciones, 3));
  geometria.setAttribute('normal', new THREE.Float32BufferAttribute(normales, 3));
  geometria.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometria.setIndex(indices);
  geometria.computeBoundingSphere();
  return geometria;
}

export function celdasDeZona(lab: Laberinto, zona: ZonaId): Celda[][] {
  const vista: Celda[][] = [];
  for (let f = 0; f < lab.filas; f++) {
    vista[f] = [];
    for (let c = 0; c < lab.columnas; c++) {
      const original = lab.celdas[f][c];
      const clon = new Celda(f, c);
      clon.esTransitable = original.esTransitable || lab.zonas[f][c] !== zona;
      clon.tipoTerreno = original.tipoTerreno;
      clon.cofre = original.cofre;
      clon.mueble = original.mueble;
      clon.fachada = original.fachada;
      vista[f][c] = clon;
    }
  }
  return vista;
}

function geometriaDeSuelo(malla: MallaSuelo): THREE.BufferGeometry {
  const geometria = new THREE.BufferGeometry();
  geometria.setAttribute('position', new THREE.BufferAttribute(malla.posiciones, 3));
  geometria.setAttribute('normal', new THREE.BufferAttribute(malla.normales, 3));
  geometria.setAttribute('uv', new THREE.BufferAttribute(malla.uvs, 2));
  const colores = new Float32Array(malla.base.length * 3);
  for (let i = 0; i < malla.base.length; i++) {
    const brillo = malla.base[i];
    colores[i * 3] = brillo;
    colores[i * 3 + 1] = brillo;
    colores[i * 3 + 2] = brillo;
  }
  geometria.setAttribute('color', new THREE.BufferAttribute(colores, 3));
  geometria.setIndex(new THREE.BufferAttribute(malla.indices, 1));
  geometria.computeBoundingSphere();
  return geometria;
}

function geometriaDeMuros(partes: readonly ParteMuros[]): THREE.BufferGeometry {
  const posiciones: number[] = [];
  const normales: number[] = [];
  const uvs: number[] = [];
  const colores: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (const parte of partes) {
    posiciones.push(...parte.posiciones);
    normales.push(...parte.normales);
    uvs.push(...parte.uvs);
    colores.push(...parte.colores);
    for (let i = 0; i < parte.indices.length; i++) indices.push(parte.indices[i] + base);
    base += parte.posiciones.length / 3;
  }
  const geometria = new THREE.BufferGeometry();
  geometria.setAttribute('position', new THREE.Float32BufferAttribute(posiciones, 3));
  geometria.setAttribute('normal', new THREE.Float32BufferAttribute(normales, 3));
  geometria.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometria.setAttribute('color', new THREE.Float32BufferAttribute(colores, 3));
  geometria.setIndex(indices);
  geometria.computeBoundingSphere();
  return geometria;
}

function aGris(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const imagen = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const datos = imagen.data;
  for (let i = 0; i < datos.length; i += 4) {
    const gris = Math.round(datos[i] * 0.299 + datos[i + 1] * 0.587 + datos[i + 2] * 0.114);
    datos[i] = gris;
    datos[i + 1] = gris;
    datos[i + 2] = gris;
  }
  ctx.putImageData(imagen, 0, 0);
  return canvas;
}

function crearMadera(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = '#8a8a8a';
  ctx.fillRect(0, 0, 32, 32);
  for (let y = 0; y < 32; y += 8) {
    ctx.fillStyle = y % 16 === 0 ? '#757575' : '#9a9a9a';
    ctx.fillRect(0, y, 32, 7);
    ctx.fillStyle = '#5c5c5c';
    ctx.fillRect(0, y + 7, 32, 1);
  }
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(Math.random() * 32);
    const y = Math.floor(Math.random() * 32);
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, y, 1, 4);
  }
  return canvas;
}

function crearYeso(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = '#b8b8b8';
  ctx.fillRect(0, 0, 32, 32);
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(Math.random() * 32);
    const y = Math.floor(Math.random() * 32);
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, y, 1, 1);
  }
  return canvas;
}

function texturaDeTipo(tipo: TexturaZona): { mapa: THREE.Texture | null; normal: THREE.Texture | null } {
  if (!HAY_DOM) return { mapa: null, normal: null };
  let canvas: HTMLCanvasElement;
  let normal: HTMLCanvasElement | null = null;
  if (tipo === 'ladrillo') {
    canvas = aGris(crearAlbedoLadrillo(32, 32, 11));
    normal = crearNormalLadrillo(32, 32);
  } else if (tipo === 'piedra') {
    canvas = aGris(crearAlbedoPiedraLisa(32, 32, 7));
  } else if (tipo === 'madera') {
    canvas = aGris(crearMadera());
  } else {
    canvas = aGris(crearYeso());
  }
  const mapa = new THREE.CanvasTexture(canvas);
  mapa.wrapS = THREE.RepeatWrapping;
  mapa.wrapT = THREE.RepeatWrapping;
  mapa.colorSpace = THREE.SRGBColorSpace;
  let mapaNormal: THREE.Texture | null = null;
  if (normal) {
    mapaNormal = new THREE.CanvasTexture(normal);
    mapaNormal.wrapS = THREE.RepeatWrapping;
    mapaNormal.wrapT = THREE.RepeatWrapping;
    mapaNormal.colorSpace = THREE.SRGBColorSpace;
  }
  return { mapa, normal: mapaNormal };
}

interface PosicionProp {
  x: number;
  y: number;
  z: number;
  giro: number;
}

function posicionDeProp(prop: PropColocado): PosicionProp {
  const cx = prop.columna + 0.5;
  const cz = prop.fila + 0.5;
  switch (prop.lado) {
    case 'n':
      return { x: cx, y: 0, z: prop.fila - 0.07, giro: 0 };
    case 's':
      return { x: cx, y: 0, z: prop.fila + 1.07, giro: Math.PI };
    case 'o':
      return { x: prop.columna - 0.07, y: 0, z: cz, giro: Math.PI / 2 };
    case 'e':
    default:
      return { x: prop.columna + 1.07, y: 0, z: cz, giro: -Math.PI / 2 };
  }
}

export function construirEscena(lab: Laberinto): Escena {
  const raiz = new THREE.Group();
  raiz.name = 'laberinto';

  const materiales: THREE.Material[] = [];
  const geometrias: THREE.BufferGeometry[] = [];
  const texturas = new Set<THREE.Texture>();

  // Materiales compartidos de los props.
  const matPiedra = new THREE.MeshStandardMaterial({ color: 0x9aa4b0, roughness: 0.95 });
  const matMadera = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.9 });
  const matHierro = new THREE.MeshStandardMaterial({ color: 0x4a4f57, roughness: 0.6, metalness: 0.5 });
  const matNicho = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 1 });
  const matHongo = new THREE.MeshStandardMaterial({
    color: 0x8fd48a, emissive: 0x2f7a3a, emissiveIntensity: 1.4, roughness: 0.6,
  });
  const matBrasa = new THREE.MeshStandardMaterial({
    color: 0xff8c3a, emissive: 0xff4a10, emissiveIntensity: 2.2, roughness: 0.8,
  });
  const matLlama = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  materiales.push(matPiedra, matMadera, matHierro, matNicho, matHongo, matBrasa, matLlama);

  const anadir = (malla: THREE.Mesh): void => {
    raiz.add(malla);
    geometrias.push(malla.geometry as THREE.BufferGeometry);
  };

  for (const estilo of ESTILOS) {
    const zona = estilo.id;
    const { mapa, normal } = texturaDeTipo(estilo.pared.textura);
    if (mapa) texturas.add(mapa);
    if (normal) texturas.add(normal);

    const suelo = construirSuelo(
      lab.filas,
      lab.columnas,
      (f, c) => lab.celdas[f][c].esTransitable && lab.zonas[f][c] === zona,
      () => 0,
    );
    if (suelo.quads > 0) {
      const geo = geometriaDeSuelo(suelo);
      const mat = new THREE.MeshStandardMaterial({
        color: estilo.suelo.color,
        roughness: estilo.suelo.roughness,
        metalness: 0.02,
        vertexColors: true,
      });
      const malla = new THREE.Mesh(geo, mat);
      malla.name = `suelo-zona-${zona}`;
      raiz.add(malla);
      geometrias.push(geo);
      materiales.push(mat);
    }

    const muros = construirMuros(
      celdasDeZona(lab, zona),
      lab.filas,
      lab.columnas,
      ALTO_MURO_AVENTURA,
      (f, c) => esTransitable(lab, f, c),
    );
    if (muros.cajas > 0) {
      const geo = geometriaDeMuros([muros.lados, muros.tapas]);
      const mat = new THREE.MeshStandardMaterial({
        color: estilo.pared.color,
        roughness: estilo.pared.roughness,
        metalness: estilo.pared.metalness,
        vertexColors: true,
        map: mapa,
        normalMap: normal,
      });
      const malla = new THREE.Mesh(geo, mat);
      malla.name = `muros-zona-${zona}`;
      raiz.add(malla);
      geometrias.push(geo);
      materiales.push(mat);
    }

    const geoTecho = techoDeZona(lab, zona);
    if (geoTecho.getAttribute('position').count > 0) {
      const matTecho = new THREE.MeshStandardMaterial({
        color: new THREE.Color(estilo.pared.color).multiplyScalar(0.55),
        roughness: 1,
        metalness: 0,
        side: THREE.DoubleSide,
      });
      const techo = new THREE.Mesh(geoTecho, matTecho);
      techo.name = `techo-zona-${zona}`;
      raiz.add(techo);
      geometrias.push(geoTecho);
      materiales.push(matTecho);
    }
  }

  // Props deterministas por zona.
  for (const estilo of ESTILOS) {
    for (const prop of propsDeZona(lab, estilo.id)) {
      const pos = posicionDeProp(prop);
      const giro = pos.giro;
      if (prop.tipo === 'pilar') {
        // Pilar adosado a la cara abierta; antes iba en el centro de la celda
        // sólida y quedaba enterrado en el bloque de piedra.
        const malla = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, ALTO_MURO_AVENTURA, 10), matPiedra);
        malla.position.set(pos.x, ALTO_MURO_AVENTURA / 2, pos.z);
        malla.name = `pilar-${prop.fila}-${prop.columna}`;
        anadir(malla);
      } else if (prop.tipo === 'nicho') {
        const malla = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.08), matNicho);
        malla.position.set(pos.x, 0.72, pos.z);
        malla.rotation.y = giro;
        malla.name = 'nicho';
        anadir(malla);
      } else if (prop.tipo === 'vela') {
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.24, 8), matMadera);
        base.position.set(pos.x, 0.32, pos.z);
        anadir(base);
        const llama = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), matLlama);
        llama.position.set(pos.x, 0.5, pos.z);
        llama.name = 'llama';
        anadir(llama);
      } else if (prop.tipo === 'barril') {
        const malla = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.5, 12), matMadera);
        malla.position.set(pos.x, 0.25, pos.z);
        malla.name = 'barril';
        anadir(malla);
        for (const y of [0.12, 0.38]) {
          const aro = new THREE.Mesh(new THREE.TorusGeometry(0.113, 0.012, 6, 16), matHierro);
          aro.rotation.x = Math.PI / 2;
          aro.position.set(pos.x, y, pos.z);
          anadir(aro);
        }
      } else if (prop.tipo === 'brasas') {
        const malla = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.34), matBrasa);
        malla.position.set(pos.x, 0.05, pos.z);
        malla.rotation.y = giro;
        malla.name = 'brasas';
        anadir(malla);
      } else if (prop.tipo === 'canalon') {
        const malla = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 10), matHierro);
        malla.rotation.z = Math.PI / 2;
        malla.rotation.y = giro;
        malla.position.set(pos.x, 0.14, pos.z);
        malla.name = 'canalon';
        anadir(malla);
      } else if (prop.tipo === 'hongo') {
        for (let i = 0; i < 3; i++) {
          const r = 0.06 + i * 0.02;
          const seta = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), matHongo);
          seta.position.set(pos.x + (i - 1) * 0.12, 0.06 + r * 0.5, pos.z + (i % 2) * 0.08);
          seta.name = 'hongo';
          anadir(seta);
        }
      } else if (prop.tipo === 'estanteria') {
        const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.9, 0.12), matMadera);
        cuerpo.position.set(pos.x, 0.78, pos.z);
        cuerpo.rotation.y = giro;
        cuerpo.name = 'estanteria';
        anadir(cuerpo);
        for (const y of [0.5, 0.72, 0.94]) {
          const balda = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.03, 0.14), matHierro);
          balda.position.set(pos.x, y, pos.z);
          balda.rotation.y = giro;
          anadir(balda);
        }
      }
    }
  }

  // Baliza de salida: arco simple y luz propia.
  const salidaX = lab.salida.columna + 0.5;
  const salidaZ = lab.salida.fila + 0.5;
  const arcoGeo = new THREE.TorusGeometry(0.42, 0.06, 8, 20, Math.PI);
  const arcoMat = new THREE.MeshStandardMaterial({
    color: 0xd9b25f, emissive: 0x7a5a18, emissiveIntensity: 0.8, roughness: 0.5, metalness: 0.4,
  });
  const arco = new THREE.Mesh(arcoGeo, arcoMat);
  arco.position.set(salidaX, 0.05, salidaZ);
  arco.name = 'arco-salida';
  raiz.add(arco);
  geometrias.push(arcoGeo);
  materiales.push(arcoMat);

  const fueraX = lab.salida.columna === lab.columnas - 1 ? 0.9 : lab.salida.columna === 0 ? -0.9 : 0;
  const fueraZ = lab.salida.fila === lab.filas - 1 ? 0.9 : lab.salida.fila === 0 ? -0.9 : 0;
  const luzSalida = new THREE.PointLight(0xffc966, 5, 7, 2);
  luzSalida.position.set(salidaX + fueraX, 1.05, salidaZ + fueraZ);
  luzSalida.name = 'luz-salida';
  raiz.add(luzSalida);

  // Luces globales de la escena.
  const hemisferio = new THREE.HemisphereLight(0x8fa3b8, 0x2a2016, 0.75);
  raiz.add(hemisferio);
  const ambiente = new THREE.AmbientLight(0xffffff, 0.32);
  raiz.add(ambiente);
  const direccional = new THREE.DirectionalLight(0xffe2b0, 0.7);
  direccional.position.set(8, 16, 6);
  raiz.add(direccional);

  // Pool de ocho luces para antorchas, velas, brasas y hongos.
  const puntosLuz: Array<{ prop: PropColocado; posicion: THREE.Vector3; color: number }> = [];
  for (const prop of lucesCercanas(lab, { x: 0, z: 0 }, 9999)) {
    const pos = posicionDeProp(prop);
    const color =
      prop.tipo === 'hongo' ? 0x7ad48a : prop.tipo === 'brasas' ? 0xff7a2a : 0xffc36a;
    puntosLuz.push({ prop, posicion: new THREE.Vector3(pos.x, 0.55, pos.z), color });
  }
  // 7 del pool + la luz de salida = 8 puntuales activas (presupuesto §9).
  const pool = Array.from({ length: 7 }, () => {
    const luz = new THREE.PointLight(0xffc36a, 0, 5.5, 2);
    luz.visible = false;
    raiz.add(luz);
    return luz;
  });

  const aplicarLuces = (pos: { x: number; z: number }): void => {
    const ordenadas = [...puntosLuz].sort((a, b) => {
      const da = (a.posicion.x - pos.x) ** 2 + (a.posicion.z - pos.z) ** 2;
      const db = (b.posicion.x - pos.x) ** 2 + (b.posicion.z - pos.z) ** 2;
      return da - db;
    });
    for (let i = 0; i < pool.length; i++) {
      const luz = pool[i];
      const elegido = ordenadas[i];
      if (!elegido) {
        luz.visible = false;
        continue;
      }
      const zona = lab.zonas[elegido.prop.fila][elegido.prop.columna];
      luz.visible = true;
      luz.position.copy(elegido.posicion);
      luz.color.setHex(elegido.color);
      luz.intensity = ESTILOS[zona].luz.punto;
    }
  };

  let ambienteActual = { ambiente: 0.32, hemisferio: 0.75, direccional: 0.7 };

  return {
    raiz,
    actualizarAmbiente(zona, dt) {
      const objetivo = ESTILOS[zona]?.luz ?? ESTILOS[0].luz;
      const k = 1 - Math.exp(-3 * Math.max(0, dt));
      ambienteActual = {
        ambiente: ambienteActual.ambiente + (objetivo.ambiente - ambienteActual.ambiente) * k,
        hemisferio: ambienteActual.hemisferio + (objetivo.hemisferio - ambienteActual.hemisferio) * k,
        direccional: ambienteActual.direccional,
      };
      ambiente.intensity = ambienteActual.ambiente;
      hemisferio.intensity = ambienteActual.hemisferio;
    },
    actualizarLuces(pos) {
      aplicarLuces(pos);
    },
    disposar() {
      for (const textura of texturas) textura.dispose();
      for (const material of materiales) material.dispose();
      for (const geometria of geometrias) geometria.dispose();
      raiz.clear();
    },
  };
}
