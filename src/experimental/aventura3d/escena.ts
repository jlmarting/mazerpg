/**
 * Escena three del laberinto de la aventura.
 *
 * Se apoya en las mallas que ya usa el 3D cenital: `construirSuelo` para el
 * piso y `construirMuros` para la roca. Cada zona se construye aparte para
 * que tenga su propio material; como el laberinto es pequeño (15×15), el
 * coste de ocho mallas es despreciable.
 *
 * Sin DOM (tests en Node) no se generan texturas de canvas: la geometría y los
 * materiales siguen siendo válidos y la escena se puede inspeccionar.
 */
import * as THREE from 'three';
import { Celda } from '../../world/Celda';
import { construirSuelo, type MallaSuelo } from '../../render/sueloMalla';
import { construirMuros, type ParteMuros } from '../../render/escenaNodo';
import { crearAlbedoLadrillo, crearNormalLadrillo } from '../../render/materiales';
import { esTransitable, type Laberinto, type ZonaId } from './laberinto';

export const ALTO_MURO_AVENTURA = 1.3;

const HAY_DOM = typeof document !== 'undefined';

interface PaletaZona {
  muro: number;
  suelo: number;
  tinte: number;
}

const PALETAS: readonly PaletaZona[] = [
  { muro: 0x6b7482, suelo: 0x3a3f47, tinte: 0x8fa3b8 },
  { muro: 0x7a4032, suelo: 0x4a2a22, tinte: 0xb87a4a },
  { muro: 0x4a5b46, suelo: 0x2f3a2d, tinte: 0x7a9a6a },
  { muro: 0x6b4f33, suelo: 0x3d2f22, tinte: 0xc4a06a },
];

export interface Escena {
  raiz: THREE.Group;
  disposar(): void;
}

/**
 * Vista de las celdas para construir SOLO los muros de una zona: el resto de
 * celdas sólidas se marcan transitables para que `construirMuros` no las
 * extruya. El suelo se filtra con `incluir`, no con esta vista.
 */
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

function texturaLadrillo(): { mapa: THREE.Texture | null; normal: THREE.Texture | null } {
  if (!HAY_DOM) return { mapa: null, normal: null };
  const albedo = new THREE.CanvasTexture(crearAlbedoLadrillo(32, 32, 11));
  const normal = new THREE.CanvasTexture(crearNormalLadrillo(32, 32));
  for (const textura of [albedo, normal]) {
    textura.wrapS = THREE.RepeatWrapping;
    textura.wrapT = THREE.RepeatWrapping;
    textura.colorSpace = THREE.SRGBColorSpace;
    textura.needsUpdate = true;
  }
  return { mapa: albedo, normal };
}

export function construirEscena(lab: Laberinto): Escena {
  const raiz = new THREE.Group();
  raiz.name = 'laberinto';

  const texturas = texturaLadrillo();
  const materiales: THREE.Material[] = [];
  const geometrias: THREE.BufferGeometry[] = [];

  for (const zona of [0, 1, 2, 3] as const) {
    const paleta = PALETAS[zona];

    const suelo = construirSuelo(
      lab.filas,
      lab.columnas,
      (f, c) => lab.celdas[f][c].esTransitable && lab.zonas[f][c] === zona,
      () => 0,
    );
    if (suelo.quads > 0) {
      const geo = geometriaDeSuelo(suelo);
      const mat = new THREE.MeshStandardMaterial({
        color: paleta.suelo,
        roughness: 0.96,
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
        color: paleta.muro,
        roughness: 0.92,
        metalness: 0.04,
        vertexColors: true,
        map: texturas.mapa,
        normalMap: texturas.normal,
      });
      const malla = new THREE.Mesh(geo, mat);
      malla.name = `muros-zona-${zona}`;
      raiz.add(malla);
      geometrias.push(geo);
      materiales.push(mat);
    }
  }

  // Balizas provisionales de entrada y salida (la fase de estética las sustituye).
  const baliza = (celda: { fila: number; columna: number }, color: number, nombre: string): void => {
    const geo = new THREE.SphereGeometry(0.16, 12, 8);
    const mat = new THREE.MeshBasicMaterial({ color });
    const malla = new THREE.Mesh(geo, mat);
    malla.position.set(celda.columna + 0.5, 0.5, celda.fila + 0.5);
    malla.name = nombre;
    raiz.add(malla);
    geometrias.push(geo);
    materiales.push(mat);
  };
  baliza(lab.entrada, 0x7fd0ff, 'baliza-entrada');
  baliza(lab.salida, 0xffd166, 'baliza-salida');

  const luzSalida = new THREE.PointLight(0xffc966, 6, 9, 2);
  luzSalida.position.set(lab.salida.columna + 0.5, 1.6, lab.salida.fila + 0.5);
  luzSalida.name = 'luz-salida';
  raiz.add(luzSalida);

  raiz.add(new THREE.HemisphereLight(0x8fa3b8, 0x1a1410, 0.5));
  const ambiente = new THREE.AmbientLight(0xffffff, 0.18);
  raiz.add(ambiente);
  const direccional = new THREE.DirectionalLight(0xffe2b0, 0.55);
  direccional.position.set(8, 16, 6);
  raiz.add(direccional);

  return {
    raiz,
    disposar() {
      for (const textura of [texturas.mapa, texturas.normal]) textura?.dispose();
      for (const material of materiales) material.dispose();
      for (const geometria of geometrias) geometria.dispose();
      raiz.clear();
    },
  };
}
