/**
 * Aventura 3D — laberinto en primera/tercera persona (experimento).
 *
 * Entrada completamente aislada del juego principal: no importa nada de
 * `main.ts` ni del renderer cenital. Este fichero es el arranque y el bucle.
 *
 * Fases: personalizando (avatar sobre peana) → jugando ⇄ pausa → victoria.
 */
import * as THREE from 'three';
import { crearHud } from './hud';
import { generarLaberinto, type Laberinto, type ZonaId } from './laberinto';
import { construirEscena, type Escena } from './escena';
import { ControlEntrada } from './entrada';
import { avanzarJugador, crearJugador, enRadioDeSalida, type Jugador } from './jugador';
import {
  FOV_PRIMERA,
  FOV_TERCERA,
  TRANSICION,
  actualizarCamara,
  alternarModo,
  cambiarZoom,
  crearEstadoCamara,
  mirar,
  type EstadoCamara,
} from './camara';
import { AvatarJugador, avatarPorDefecto, sanearAvatar, type OpcionesAvatar } from './avatar';
import { montarEditor, type EditorAvatar } from './editorAvatar';
import { ESTILOS } from './zonas';
import {
  avanzarCronometro,
  arrancarCronometro,
  detenerCronometro,
  guardarRecord,
  leerOpcionesDeUrl,
  leerRecord,
  nuevoCronometro,
  pausarCronometro,
  reanudarCronometro,
} from './estado';
import { dibujarMapa, type PasoRuta } from './mapa';

export interface DebugAventura {
  estado: string;
  semilla: number;
  posicion: { x: number; z: number };
  tiempoMs: number;
  modoCamara: string;
  drawCalls: number;
  fps: number;
  frames: number;
  irAEntrada(): void;
  irASalida(): void;
  entrar(): void;
  pausar(): void;
  reanudar(): void;
}

declare global {
  interface Window {
    __aventura3d?: DebugAventura;
  }
}

const SENSIBILIDAD_BASE = 0.0022;
const CLAVE_AVATAR = 'mazerpg.aventura3d.avatar';
const CLAVE_SENSIBILIDAD = 'mazerpg.aventura3d.sensibilidad';
const CLAVE_INVERTIR = 'mazerpg.aventura3d.invertirY';

type Fase = 'personalizando' | 'jugando' | 'pausa' | 'victoria';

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

function cargarOpcionesGuardadas(): OpcionesAvatar {
  try {
    const crudo = localStorage.getItem(CLAVE_AVATAR);
    if (!crudo) return avatarPorDefecto();
    return sanearAvatar(JSON.parse(crudo));
  } catch {
    return avatarPorDefecto();
  }
}

function guardarOpciones(opciones: OpcionesAvatar): void {
  try {
    localStorage.setItem(CLAVE_AVATAR, JSON.stringify(opciones));
  } catch {
    // Sin almacenamiento: la partida sigue con el avatar en memoria.
  }
}

function leerBooleano(clave: string, defecto: boolean): boolean {
  try {
    const valor = localStorage.getItem(clave);
    return valor === null ? defecto : valor === '1';
  } catch {
    return defecto;
  }
}

function leerNumero(clave: string, defecto: number): number {
  try {
    const valor = Number(localStorage.getItem(clave));
    return Number.isFinite(valor) && valor > 0 ? valor : defecto;
  } catch {
    return defecto;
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

  const camara = new THREE.PerspectiveCamera(FOV_PRIMERA, window.innerWidth / window.innerHeight, 0.05, 60);

  const { semilla, tamano } = leerOpcionesDeUrl(window.location.search);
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

function crearCapsula(opciones: OpcionesAvatar): THREE.Group {
  const grupo = new THREE.Group();
  const cuerpo = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.19, 0.46, 6, 14),
    new THREE.MeshStandardMaterial({ color: opciones.zonas.torso, roughness: 0.85 }),
  );
  cuerpo.position.y = 0.45;
  const cabeza = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 16, 12),
    new THREE.MeshStandardMaterial({ color: opciones.zonas.piel, roughness: 0.7 }),
  );
  cabeza.position.y = 0.85;
  grupo.add(cuerpo, cabeza);
  return grupo;
}

function crearPreview(escena: THREE.Scene): THREE.Group {
  const preview = new THREE.Group();
  preview.name = 'preview-avatar';

  const peana = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.86, 0.1, 40),
    new THREE.MeshStandardMaterial({ color: 0x24262d, roughness: 0.7, metalness: 0.2 }),
  );
  peana.position.y = -0.05;
  preview.add(peana);

  const luzClave = new THREE.PointLight(0xffd9a0, 10, 9, 2);
  luzClave.position.set(1.6, 2.3, 1.8);
  const luzRelleno = new THREE.PointLight(0x6f9fd8, 6, 9, 2);
  luzRelleno.position.set(-1.8, 1.6, -1.2);
  preview.add(luzClave, luzRelleno);

  escena.add(preview);
  return preview;
}

function crearManos(opciones: OpcionesAvatar): {
  grupo: THREE.Group;
  piel: THREE.MeshStandardMaterial;
  manga: THREE.MeshStandardMaterial;
} {
  const grupo = new THREE.Group();
  grupo.name = 'manos-primera-persona';
  const piel = new THREE.MeshStandardMaterial({
    color: opciones.zonas.piel, roughness: 0.7,
    emissive: opciones.zonas.piel, emissiveIntensity: 0.25,
  });
  const manga = new THREE.MeshStandardMaterial({
    color: opciones.zonas.torso, roughness: 0.85,
    emissive: opciones.zonas.torso, emissiveIntensity: 0.15,
  });
  for (const lado of [-1, 1]) {
    const mano = new THREE.Group();
    // Palma cerca de la cámara y manga hacia abajo: la cámara ve la mano, no
    // el tapón del cilindro.
    const palma = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.11), piel);
    mano.add(palma);
    for (let i = 0; i < 4; i++) {
      const dedo = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.05, 3, 6), piel);
      dedo.rotation.x = Math.PI / 2;
      dedo.position.set(-0.033 + i * 0.022, 0, -0.075);
      mano.add(dedo);
    }
    const pulgar = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.04, 3, 6), piel);
    pulgar.rotation.x = Math.PI / 2;
    pulgar.rotation.z = lado * 0.5;
    pulgar.position.set(lado * 0.05, 0.005, -0.03);
    mano.add(pulgar);
    const brazo = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 8), manga);
    brazo.position.set(lado * 0.01, -0.1, 0.03);
    brazo.rotation.x = -0.2;
    mano.add(brazo);
    mano.position.set(lado * 0.18, -0.25, -0.4);
    mano.rotation.x = -0.1;
    mano.rotation.y = lado * -0.1;
    grupo.add(mano);
  }
  return { grupo, piel, manga };
}

function recargarConSemilla(semilla: number, tamano: number): void {
  const parametros = new URLSearchParams(window.location.search);
  parametros.set('seed', String(semilla));
  parametros.set('size', String(tamano));
  window.location.search = parametros.toString();
}

export function arrancar(): void {
  const { hud, renderer, escena, camara, lab, escenaLaberinto, lienzo } = prepararArranque();
  hud.setFase('cargando');
  hud.setCargando(0.1, 'Preparando la escena…');

  const control = new ControlEntrada(lienzo, {
    sensibilidad: leerNumero(CLAVE_SENSIBILIDAD, 1),
    invertirY: leerBooleano(CLAVE_INVERTIR, false),
  });
  const jugador: Jugador = crearJugador(lab);
  const estadoCamara: EstadoCamara = crearEstadoCamara();
  estadoCamara.yaw = jugador.rumbo;
  if (new URLSearchParams(window.location.search).get('cam') === 'tercera') {
    alternarModo(estadoCamara);
  }

  const preview = crearPreview(escena);
  preview.visible = false;
  let fase: Fase = 'personalizando';
  let opciones = cargarOpcionesGuardadas();
  const manos = crearManos(opciones);
  manos.grupo.visible = false;
  camara.add(manos.grupo);
  escena.add(camara);
  let avatar: AvatarJugador | null = null;
  let raizAvatar: THREE.Object3D | null = null;
  let cargaAvatar = 0;
  let temporizadorAvatar = 0;
  let giroAvatar = 0;
  let arrastrando = false;
  let ultimoX = 0;

  const reloj = new THREE.Clock();
  const colorTemporal = new THREE.Color();
  const fondo = new THREE.Color(0x0b0d10);
  escena.background = fondo;
  const cronometro = nuevoCronometro();
  const ruta: PasoRuta[] = [];
  let ultimaCelda = '';
  let fpsEma = 60;
  let frames = 0;

  const zonaDe = (x: number, z: number): ZonaId => {
    const fila = Math.max(0, Math.min(lab.filas - 1, Math.floor(z)));
    const columna = Math.max(0, Math.min(lab.columnas - 1, Math.floor(x)));
    return lab.zonas[fila][columna];
  };
  hud.setZona(ESTILOS[zonaDe(jugador.x, jugador.z)].nombre);
  hud.setTiempo(0);

  const editor: EditorAvatar = montarEditor(
    document.getElementById('editor') as HTMLElement,
    opciones,
    (nuevas) => {
      opciones = nuevas;
      guardarOpciones(opciones);
      editor.setEstadoCarga('Cargando avatar…');
      window.clearTimeout(temporizadorAvatar);
      temporizadorAvatar = window.setTimeout(() => {
        void cargarAvatar(opciones);
      }, 180);
    },
    () => entrar(),
  );

  async function cargarAvatar(nuevas: OpcionesAvatar): Promise<void> {
    const id = ++cargaAvatar;
    manos.piel.color.set(nuevas.zonas.piel);
    manos.piel.emissive.set(nuevas.zonas.piel);
    manos.manga.color.set(nuevas.zonas.torso);
    manos.manga.emissive.set(nuevas.zonas.torso);
    const siguiente = new AvatarJugador();
    const rig = await siguiente.cargar(nuevas);
    if (id !== cargaAvatar) {
      siguiente.liberar();
      return;
    }

    if (raizAvatar) raizAvatar.removeFromParent();
    avatar?.liberar();
    avatar = siguiente;
    raizAvatar = rig?.raiz ?? crearCapsula(nuevas);

    if (fase === 'personalizando') {
      preview.add(raizAvatar);
      raizAvatar.rotation.y = giroAvatar;
      editor.setEstadoCarga(rig ? null : 'Modelo 3D no disponible: se usa una figura provisional.');
    } else {
      escena.add(raizAvatar);
      raizAvatar.position.set(jugador.x, 0, jugador.z);
      raizAvatar.rotation.y = jugador.rumbo;
    }
  }

  function entrar(): void {
    if (fase !== 'personalizando') return;
    fase = 'jugando';
    editor.disponer();
    preview.visible = false;
    escenaLaberinto.raiz.visible = true;
    if (raizAvatar) {
      raizAvatar.removeFromParent();
      escena.add(raizAvatar);
      raizAvatar.position.set(jugador.x, 0, jugador.z);
      raizAvatar.rotation.y = jugador.rumbo;
    }
    hud.setFase('jugando');
    hud.setAviso('Haz clic para capturar el ratón · WASD · V cámara · rueda: zoom');
    control.solicitarBloqueo();
    debug.estado = 'jugando';
  }

  function pausar(): void {
    if (fase !== 'jugando') return;
    fase = 'pausa';
    pausarCronometro(cronometro);
    hud.setFase('pausa');
    hud.setAviso(null);
    control.liberarBloqueo();
    debug.estado = 'pausa';
  }

  function reanudar(): void {
    if (fase !== 'pausa') return;
    fase = 'jugando';
    reanudarCronometro(cronometro);
    hud.setFase('jugando');
    control.solicitarBloqueo();
    debug.estado = 'jugando';
  }

  function ganar(): void {
    if (fase !== 'jugando') return;
    fase = 'victoria';
    detenerCronometro(cronometro);
    let anterior: number | null = null;
    let nuevoRecord = false;
    try {
      // La referencia global a `localStorage` también puede lanzar en un
      // contexto opaco; si falla, la victoria se muestra sin récord.
      anterior = leerRecord(window.localStorage, lab.filas);
      nuevoRecord = guardarRecord(window.localStorage, cronometro.ms, lab.filas);
    } catch {
      anterior = null;
      nuevoRecord = false;
    }
    hud.setAviso(null);
    control.liberarBloqueo();
    hud.mostrarVictoria({
      tiempoMs: cronometro.ms,
      recordMs: nuevoRecord ? cronometro.ms : anterior,
      semilla: lab.semilla,
      nuevoRecord,
    });
    debug.estado = 'victoria';
  }

  const ajustarReticula = (): void => {
    hud.setReticula(control.estaBloqueado && estadoCamara.modo === 'primera' && fase === 'jugando');
  };

  const debug: DebugAventura = {
    estado: 'personalizando',
    semilla: lab.semilla,
    posicion: jugador,
    get tiempoMs() {
      return cronometro.ms;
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
    get frames() {
      return frames;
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
    entrar,
    pausar,
    reanudar,
  };
  window.__aventura3d = debug;

  control.onAccion('camara', () => {
    if (fase !== 'jugando') return;
    alternarModo(estadoCamara);
    ajustarReticula();
  });

  control.onZoom((delta) => {
    if (fase !== 'jugando' || estadoCamara.modo !== 'tercera') return;
    cambiarZoom(estadoCamara, delta);
  });

  control.onAccion('pausa', () => {
    if (fase === 'jugando') pausar();
    else if (fase === 'pausa') reanudar();
  });

  control.onAccion('reiniciar', () => {
    if (fase === 'jugando' || fase === 'pausa') recargarConSemilla(lab.semilla, lab.filas);
  });

  control.onBloqueo((bloqueado) => {
    if (fase === 'jugando' && !bloqueado) {
      pausar();
      return;
    }
    ajustarReticula();
    if (fase === 'jugando') hud.setAviso(bloqueado ? null : 'Ratón liberado — haz clic para seguir');
  });

  // Botones del panel de victoria y de pausa.
  document.getElementById('btn-reanudar')?.addEventListener('click', reanudar);
  document.getElementById('btn-otra')?.addEventListener('click', () => {
    recargarConSemilla((Math.random() * 0x100000000) >>> 0, lab.filas);
  });
  document.getElementById('btn-misma')?.addEventListener('click', () => {
    recargarConSemilla(lab.semilla, lab.filas);
  });
  document.getElementById('btn-mapa')?.addEventListener('click', () => {
    const lienzoMapa = document.getElementById('mapa-victoria') as HTMLCanvasElement | null;
    const boton = document.getElementById('btn-mapa');
    if (!lienzoMapa) return;
    if (lienzoMapa.hidden) {
      dibujarMapa(lienzoMapa, lab, ruta);
      lienzoMapa.hidden = false;
      if (boton) boton.textContent = 'Ocultar mapa';
    } else {
      lienzoMapa.hidden = true;
      if (boton) boton.textContent = 'Ver mapa';
    }
  });

  // Ajustes de ratón (persistidos).
  const rangoSensibilidad = document.getElementById('ajuste-sensibilidad') as HTMLInputElement | null;
  const casillaInvertir = document.getElementById('ajuste-invertir') as HTMLInputElement | null;
  if (rangoSensibilidad) {
    rangoSensibilidad.value = String(control.sensibilidad);
    rangoSensibilidad.addEventListener('input', () => {
      control.sensibilidad = Number(rangoSensibilidad.value) || 1;
      try {
        localStorage.setItem(CLAVE_SENSIBILIDAD, String(control.sensibilidad));
      } catch {
        // Sin almacenamiento.
      }
    });
  }
  if (casillaInvertir) {
    casillaInvertir.checked = control.invertirY;
    casillaInvertir.addEventListener('change', () => {
      control.invertirY = casillaInvertir.checked;
      try {
        localStorage.setItem(CLAVE_INVERTIR, control.invertirY ? '1' : '0');
      } catch {
        // Sin almacenamiento.
      }
    });
  }

  // Arrastre para girar el avatar en el editor.
  const alPulsar = (e: PointerEvent): void => {
    if (fase !== 'personalizando') return;
    arrastrando = true;
    ultimoX = e.clientX;
  };
  const alMover = (e: PointerEvent): void => {
    if (!arrastrando) return;
    giroAvatar -= (e.clientX - ultimoX) * 0.012;
    ultimoX = e.clientX;
    if (raizAvatar) raizAvatar.rotation.y = giroAvatar;
  };
  const alSoltar = (): void => {
    arrastrando = false;
  };
  lienzo.addEventListener('pointerdown', alPulsar);
  window.addEventListener('pointermove', alMover);
  window.addEventListener('pointerup', alSoltar);

  escenaLaberinto.raiz.visible = false;
  preview.visible = true;
  camara.fov = 45;
  camara.updateProjectionMatrix();
  camara.position.set(-0.45, 0.78, 1.75);
  camara.lookAt(-0.45, 0.46, 0);
  hud.setFase('personalizando');
  hud.setCargando(0, '');
  void cargarAvatar(opciones);

  const bucle = (): void => {
    const ahora = performance.now();
    const dt = Math.min(0.05, reloj.getDelta());
    if (dt > 0) fpsEma = fpsEma * 0.92 + (1 / dt) * 0.08;
    frames++;

    if (fase === 'personalizando') {
      if (!arrastrando) giroAvatar += dt * 0.35;
      if (raizAvatar) raizAvatar.rotation.y = giroAvatar;
      avatar?.actualizar(ahora);
      camara.position.set(-0.45, 0.78, 1.75);
      camara.lookAt(-0.45, 0.46, 0);
    } else if (fase === 'jugando') {
      const entradaActual = control.entrada();
      if (
        cronometro.fase === 'listo' &&
        (entradaActual.adelante || entradaActual.atras || entradaActual.izquierda || entradaActual.derecha)
      ) {
        arrancarCronometro(cronometro);
      }
      avanzarCronometro(cronometro, dt * 1000);
      hud.setTiempo(cronometro.ms);

      const raton = control.consumirRaton();
      if (raton.dx !== 0 || raton.dy !== 0) {
        const sensibilidad = SENSIBILIDAD_BASE * control.sensibilidad;
        mirar(estadoCamara, raton.dx, raton.dy * (control.invertirY ? -1 : 1), sensibilidad);
      }

      avanzarJugador(lab, jugador, entradaActual, estadoCamara.yaw, dt);
      const moviendose = Math.hypot(jugador.velX, jugador.velZ) > 0.02;
      const alinear = moviendose && entradaActual.adelante && !entradaActual.izquierda && !entradaActual.derecha;
      const vista = actualizarCamara(estadoCamara, jugador, jugador.rumbo, dt, lab, alinear);
      camara.position.set(vista.posicion.x, vista.posicion.y, vista.posicion.z);
      camara.lookAt(vista.mira.x, vista.mira.y, vista.mira.z);

      const fovObjetivo = estadoCamara.modo === 'primera' ? FOV_PRIMERA : FOV_TERCERA;
      if (Math.abs(camara.fov - fovObjetivo) > 0.05) {
        const paso = Math.min(1, dt / TRANSICION);
        camara.fov += (fovObjetivo - camara.fov) * paso;
        camara.updateProjectionMatrix();
      }

      if (raizAvatar) {
        raizAvatar.position.set(jugador.x, 0, jugador.z);
        raizAvatar.rotation.y = jugador.rumbo;
        raizAvatar.visible = estadoCamara.modo === 'tercera' && estadoCamara.distancia > 0.5;
      }
      avatar?.estado(moviendose ? 'walking' : 'idle');
      avatar?.actualizar(ahora);

      const zona = zonaDe(jugador.x, jugador.z);
      hud.setZona(ESTILOS[zona].nombre);
      escenaLaberinto.actualizarAmbiente(zona, dt);
      escenaLaberinto.actualizarLuces({ x: jugador.x, z: jugador.z });
      const niebla = escena.fog as THREE.FogExp2;
      const k = 1 - Math.exp(-3 * dt);
      niebla.color.lerp(colorTemporal.setHex(ESTILOS[zona].niebla.color), k);
      niebla.density += (ESTILOS[zona].niebla.densidad - niebla.density) * k;
      fondo.lerp(colorTemporal, k * 0.8);

      const celda = `${Math.floor(jugador.z)}:${Math.floor(jugador.x)}`;
      if (celda !== ultimaCelda) {
        ultimaCelda = celda;
        ruta.push({ fila: Math.floor(jugador.z), columna: Math.floor(jugador.x) });
      }

      if (enRadioDeSalida(lab, jugador)) ganar();
    }

    manos.grupo.visible =
      fase === 'jugando' &&
      (estadoCamara.modo === 'primera' || (estadoCamara.modo === 'tercera' && estadoCamara.zoom === 2));

    renderer.render(escena, camara);

    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      hud.setDebug(
        `fps ${fpsEma.toFixed(0)}\ndraw ${renderer.info.render.calls}\n` +
          `x ${jugador.x.toFixed(2)} z ${jugador.z.toFixed(2)}\n` +
          `cam ${estadoCamara.modo} zoom ${estadoCamara.zoom} d ${estadoCamara.distancia.toFixed(2)}\nfase ${fase} t ${cronometro.ms.toFixed(0)}`,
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
