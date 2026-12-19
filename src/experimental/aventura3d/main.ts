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
import {
  FOV_PRIMERA,
  FOV_TERCERA,
  TRANSICION,
  actualizarCamara,
  alternarModo,
  crearEstadoCamara,
  mirar,
  type EstadoCamara,
} from './camara';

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

const SENSIBILIDAD_BASE = 0.0022;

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
  const parametros = new URLSearchParams(window.location.search);

  const hud = crearHud();
  const renderer = crearRenderer(lienzo);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x0b0d10, 1);

  const escena = new THREE.Scene();
  escena.fog = new THREE.FogExp2(0x0b0d10, 0.035);

  const camara = new THREE.PerspectiveCamera(FOV_PRIMERA, window.innerWidth / window.innerHeight, 0.05, 60);

  const semilla = parametros.has('seed') ? Number(parametros.get('seed')) : undefined;
  const tamano = parametros.has('size') ? Number(parametros.get('size')) : undefined;
  const lab = generarLaberinto({ semilla, filas: tamano, columnas: tamano });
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

export function arrancar(): void {
  const { hud, renderer, escena, camara, lab, lienzo } = prepararArranque();
  hud.setFase('cargando');
  hud.setCargando(0.1, 'Preparando la escena…');

  const control = new ControlEntrada(lienzo, { sensibilidad: 1, invertirY: false });
  const jugador: Jugador = crearJugador(lab);
  const estadoCamara: EstadoCamara = crearEstadoCamara();
  estadoCamara.yaw = jugador.rumbo;
  if (new URLSearchParams(window.location.search).get('cam') === 'tercera') {
    alternarModo(estadoCamara);
  }

  const reloj = new THREE.Clock();
  let fpsEma = 60;
  let tiempoMs = 0;

  const ajustarReticula = (): void => {
    hud.setReticula(control.estaBloqueado && estadoCamara.modo === 'primera');
  };

  const debug: DebugAventura = {
    estado: 'cargando',
    semilla: lab.semilla,
    posicion: jugador,
    get tiempoMs() {
      return tiempoMs;
    },
    get modoCamara() {
      return estadoCamara.modo;
    },
    get drawCalls() {
      return renderer.info.render.calls;
    },
    get fps() {
      return fpsEma;
    },
    irAEntrada() {
      jugador.x = lab.entrada.columna + 1.5;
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

  control.onAccion('camara', () => {
    alternarModo(estadoCamara);
    ajustarReticula();
  });

  control.onBloqueo((bloqueado) => {
    ajustarReticula();
    hud.setAviso(bloqueado ? null : 'Ratón liberado — haz clic para seguir');
  });

  hud.setZona('Cripta');
  hud.setCargando(1, 'Listo');
  hud.setFase('jugando');
  hud.setAviso('Haz clic para capturar el ratón y moverte con WASD · V cambia de cámara');
  debug.estado = 'jugando';

  const bucle = (): void => {
    const dt = Math.min(0.05, reloj.getDelta());
    if (dt > 0) fpsEma = fpsEma * 0.92 + (1 / dt) * 0.08;
    tiempoMs += dt * 1000;

    const raton = control.consumirRaton();
    if (raton.dx !== 0 || raton.dy !== 0) {
      const sensibilidad = SENSIBILIDAD_BASE * control.sensibilidad;
      mirar(
        estadoCamara,
        raton.dx,
        raton.dy * (control.invertirY ? -1 : 1),
        sensibilidad,
      );
    }

    avanzarJugador(lab, jugador, control.entrada(), estadoCamara.yaw, dt);
    const moviendose = Math.hypot(jugador.velX, jugador.velZ) > 0.02;
    const vista = actualizarCamara(estadoCamara, jugador, jugador.rumbo, dt, lab, moviendose);
    camara.position.set(vista.posicion.x, vista.posicion.y, vista.posicion.z);
    camara.lookAt(vista.mira.x, vista.mira.y, vista.mira.z);

    const fovObjetivo = estadoCamara.modo === 'primera' ? FOV_PRIMERA : FOV_TERCERA;
    if (Math.abs(camara.fov - fovObjetivo) > 0.05) {
      const paso = Math.min(1, dt / TRANSICION);
      camara.fov += (fovObjetivo - camara.fov) * paso;
      camara.updateProjectionMatrix();
    }

    renderer.render(escena, camara);

    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      hud.setDebug(
        `fps ${fpsEma.toFixed(0)}\ndraw ${renderer.info.render.calls}\n` +
          `x ${jugador.x.toFixed(2)} z ${jugador.z.toFixed(2)}\n` +
          `cam ${estadoCamara.modo} d ${estadoCamara.distancia.toFixed(2)}\nestado ${debug.estado}`,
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
