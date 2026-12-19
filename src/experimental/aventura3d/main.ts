/**
 * Aventura 3D — laberinto en primera/tercera persona (experimento).
 *
 * Entrada completamente aislada del juego principal: no importa nada de
 * `main.ts` ni del renderer cenital. Este fichero es el arranque y el bucle.
 */
import * as THREE from 'three';
import { crearHud } from './hud';
import { generarLaberinto } from './laberinto';
import { construirEscena, type Escena } from './escena';

export interface DebugAventura {
  estado: string;
  semilla: number;
  posicion: { x: number; z: number };
  tiempoMs: number;
  modoCamara: string;
  drawCalls: number;
  fps: number;
  irAEntrada(): void;
  irASalida(): void;
}

declare global {
  interface Window {
    __aventura3d?: DebugAventura;
  }
}

interface Arranque {
  hud: ReturnType<typeof crearHud>;
  renderer: THREE.WebGLRenderer;
  escena: THREE.Scene;
  camara: THREE.PerspectiveCamera;
  lab: ReturnType<typeof generarLaberinto>;
  escenaLaberinto: Escena;
}

function crearRenderer(lienzo: HTMLCanvasElement): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer({
      canvas: lienzo,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch {
    throw new Error('Este navegador no puede crear un contexto WebGL para la aventura 3D.');
  }
}

function prepararArranque(): Arranque {
  const lienzo = document.getElementById('lienzo') as HTMLCanvasElement | null;
  if (!lienzo) throw new Error('Falta el canvas #lienzo');

  const hud = crearHud();
  const renderer = crearRenderer(lienzo);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x0b0d10, 1);

  const escena = new THREE.Scene();
  escena.fog = new THREE.FogExp2(0x0b0d10, 0.035);

  const camara = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 60);

  const lab = generarLaberinto();
  const escenaLaberinto = construirEscena(lab);
  escena.add(escenaLaberinto.raiz);
  camara.position.set(lab.entrada.columna + 0.5, 0.8, lab.entrada.fila + 0.5);
  camara.lookAt(lab.entrada.columna + 2.5, 0.8, lab.entrada.fila + 0.5);

  window.addEventListener('resize', () => {
    camara.aspect = window.innerWidth / window.innerHeight;
    camara.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  return { hud, renderer, escena, camara, lab, escenaLaberinto };
}

export function arrancar(): void {
  const { hud, renderer, escena, camara, lab } = prepararArranque();
  hud.setFase('cargando');
  hud.setCargando(0.1, 'Preparando la escena…');

  const reloj = new THREE.Clock();
  let fpsEma = 60;
  let tiempoMs = 0;
  const posicion = { x: lab.entrada.columna + 0.5, z: lab.entrada.fila + 0.5 };

  const debug: DebugAventura = {
    estado: 'cargando',
    semilla: lab.semilla,
    posicion,
    get tiempoMs() {
      return tiempoMs;
    },
    modoCamara: 'primera',
    get drawCalls() {
      return renderer.info.render.calls;
    },
    get fps() {
      return fpsEma;
    },
    irAEntrada() {},
    irASalida() {},
  };
  window.__aventura3d = debug;

  hud.setZona('Cripta');

  const bucle = (): void => {
    const dt = Math.min(0.05, reloj.getDelta());
    if (dt > 0) fpsEma = fpsEma * 0.92 + (1 / dt) * 0.08;
    tiempoMs += dt * 1000;

    renderer.render(escena, camara);

    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      hud.setDebug(`fps ${fpsEma.toFixed(0)}\ndraw ${renderer.info.render.calls}\nestado ${debug.estado}`);
    }

    requestAnimationFrame(bucle);
  };

  hud.setCargando(1, 'Listo');
  hud.setFase('jugando');
  debug.estado = 'jugando';
  requestAnimationFrame(bucle);
}

try {
  arrancar();
} catch (error) {
  const mensaje = error instanceof Error ? error.message : String(error);
  const nodo = document.getElementById('cargando-texto');
  if (nodo) nodo.textContent = mensaje;
  console.error(error);
}
