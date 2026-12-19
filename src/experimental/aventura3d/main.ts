/**
 * Aventura 3D — laberinto en primera/tercera persona (experimento).
 *
 * Entrada completamente aislada del juego principal: no importa nada de
 * `main.ts` ni del renderer cenital. Este fichero es el arranque y el bucle.
 */
import * as THREE from 'three';
import { crearHud } from './hud';
import { generarLaberinto, type Laberinto } from './laberinto';
import { construirEscena, type Escena } from './escena';
import { ControlEntrada } from './entrada';
import { avanzarJugador, crearJugador, type Jugador } from './jugador';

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

const ALTURA_OJO = 0.8;
const SENSIBILIDAD_BASE = 0.0022;
const PITCH_MAX = (85 * Math.PI) / 180;

interface Arranque {
  hud: ReturnType<typeof crearHud>;
  renderer: THREE.WebGLRenderer;
  escena: THREE.Scene;
  camara: THREE.PerspectiveCamera;
  lab: Laberinto;
  escenaLaberinto: Escena;
  lienzo: HTMLCanvasElement;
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

  window.addEventListener('resize', () => {
    camara.aspect = window.innerWidth / window.innerHeight;
    camara.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  return { hud, renderer, escena, camara, lab, escenaLaberinto, lienzo };
}

function direccionDeVista(yaw: number, pitch: number): THREE.Vector3 {
  const cos = Math.cos(pitch);
  return new THREE.Vector3(Math.sin(yaw) * cos, Math.sin(pitch), Math.cos(yaw) * cos);
}

export function arrancar(): void {
  const { hud, renderer, escena, camara, lab, lienzo } = prepararArranque();
  hud.setFase('cargando');
  hud.setCargando(0.1, 'Preparando la escena…');

  const control = new ControlEntrada(lienzo, { sensibilidad: 1, invertirY: false });
  const jugador: Jugador = crearJugador(lab);
  let yaw = Math.PI / 2;
  let pitch = 0;

  const reloj = new THREE.Clock();
  let fpsEma = 60;
  let tiempoMs = 0;

  const colocarCamara = (): void => {
    camara.position.set(jugador.x, ALTURA_OJO, jugador.z);
    const destino = direccionDeVista(yaw, pitch).add(camara.position);
    camara.lookAt(destino);
  };

  const debug: DebugAventura = {
    estado: 'cargando',
    semilla: lab.semilla,
    posicion: jugador,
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
    irAEntrada() {
      jugador.x = lab.entrada.columna + 0.5;
      jugador.z = lab.entrada.fila + 0.5;
      jugador.velX = 0;
      jugador.velZ = 0;
    },
    irASalida() {
      jugador.x = lab.salida.columna + 0.5;
      jugador.z = lab.salida.fila + 0.5;
      jugador.velX = 0;
      jugador.velZ = 0;
    },
  };
  window.__aventura3d = debug;

  control.onBloqueo((bloqueado) => {
    hud.setReticula(bloqueado);
    hud.setAviso(bloqueado ? null : 'Ratón liberado — haz clic para seguir');
  });

  hud.setZona('Cripta');
  hud.setCargando(1, 'Listo');
  hud.setFase('jugando');
  hud.setAviso('Haz clic para capturar el ratón y moverte con WASD');
  debug.estado = 'jugando';
  colocarCamara();

  const bucle = (): void => {
    const dt = Math.min(0.05, reloj.getDelta());
    if (dt > 0) fpsEma = fpsEma * 0.92 + (1 / dt) * 0.08;
    tiempoMs += dt * 1000;

    const raton = control.consumirRaton();
    if (raton.dx !== 0 || raton.dy !== 0) {
      const sensibilidad = SENSIBILIDAD_BASE * control.sensibilidad;
      yaw -= raton.dx * sensibilidad;
      pitch -= raton.dy * sensibilidad * (control.invertirY ? -1 : 1);
      pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitch));
    }

    avanzarJugador(lab, jugador, control.entrada(), yaw, dt);
    colocarCamara();
    renderer.render(escena, camara);

    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      hud.setDebug(
        `fps ${fpsEma.toFixed(0)}\ndraw ${renderer.info.render.calls}\n` +
          `x ${jugador.x.toFixed(2)} z ${jugador.z.toFixed(2)}\nestado ${debug.estado}`,
      );
    }

    requestAnimationFrame(bucle);
  };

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
