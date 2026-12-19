import { Celda } from '../../world/Celda';
import type { Laberinto, ZonaId } from './laberinto';
import {
  ALTURA_NARIZ,
  ALTURA_OJO,
  ALTURA_TECHO,
  DIST_BASE,
  MARGEN_MURO,
  MARGEN_TECHO,
  PITCH_MAX,
  ZOOM_DISTANCIAS,
  actualizarCamara,
  alternarModo,
  cambiarZoom,
  crearEstadoCamara,
  distanciaAMuro,
  mirar,
  type EstadoCamara,
} from './camara';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) throw new Error(`FALLO: ${mensaje}`);
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function cercano(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

function labAbierto(filas: number, columnas: number): Laberinto {
  const celdas: Celda[][] = [];
  const zonas: ZonaId[][] = [];
  for (let f = 0; f < filas; f++) {
    celdas[f] = [];
    zonas[f] = [];
    for (let c = 0; c < columnas; c++) {
      const celda = new Celda(f, c);
      celda.esTransitable = true;
      celdas[f][c] = celda;
      zonas[f][c] = 0;
    }
  }
  return {
    filas,
    columnas,
    semilla: 1,
    celdas,
    entrada: { fila: 1, columna: 0 },
    salida: { fila: filas - 1, columna: columnas - 1 },
    distancia: 0,
    zonas,
  };
}

function solidas(lab: Laberinto, celdas: Array<[number, number]>): void {
  for (const [f, c] of celdas) lab.celdas[f][c].esTransitable = false;
}

function actualizarMuchas(
  cam: EstadoCamara,
  rumbo: number,
  lab: Laberinto,
  pasos: number,
  dt: number,
  moviendose: boolean,
): void {
  for (let i = 0; i < pasos; i++) {
    actualizarCamara(cam, { x: 1.5, z: 1.5 }, rumbo, dt, lab, moviendose);
  }
}

function main(): void {
  // Pitch acotado
  {
    const cam = crearEstadoCamara();
    mirar(cam, 0, -100000, 0.01);
    assert(cercano(cam.pitch, PITCH_MAX), 'el pitch se acota al máximo de 85°');
    mirar(cam, 0, 200000, 0.01);
    assert(cercano(cam.pitch, -PITCH_MAX), 'el pitch se acota al mínimo de -85°');
  }

  // Yaw normalizado
  {
    const cam = crearEstadoCamara();
    mirar(cam, 100000, 0, 0.01);
    assert(Math.abs(cam.yaw) <= Math.PI + 1e-9, 'el yaw se mantiene en [-π, π]');
    mirar(cam, -200000, 0, 0.01);
    assert(Math.abs(cam.yaw) <= Math.PI + 1e-9, 'el yaw sigue normalizado tras girar al otro lado');
  }

  // DDA
  {
    const lab = labAbierto(5, 5);
    solidas(lab, [[1, 2]]);
    const d = distanciaAMuro(lab, 1.5, 1.5, 1, 0, 5);
    assert(cercano(d, 0.5 - MARGEN_MURO, 1e-6), 'el rayo se detiene en el muro menos el margen');
    const abierto = distanciaAMuro(lab, 2.5, 2.5, 1, 0, 1);
    assert(cercano(abierto, 1, 1e-6), 'sin muro el rayo llega al máximo');
  }

  // Tercera persona: muro muy cerca → la cámara se pega pero no entra
  {
    const lab = labAbierto(5, 5);
    solidas(lab, [[1, 0]]);
    const cam = crearEstadoCamara();
    cam.modo = 'tercera';
    cam.yaw = Math.PI / 2;
    const vista = actualizarCamara(cam, { x: 1.5, z: 1.5 }, Math.PI / 2, 1 / 60, lab, false);
    const distancia = Math.hypot(vista.posicion.x - 1.5, vista.posicion.z - 1.5);
    assert(cercano(distancia, 0.32, 1e-6), 'un muro a 0,5 deja la cámara antes del muro');
    assert(vista.posicion.x > 1, 'la cámara no entra en la celda sólida');
  }

  // Tercera persona: jugador pegado al muro por detrás
  {
    const lab = labAbierto(5, 5);
    solidas(lab, [[1, 0]]);
    const cam = crearEstadoCamara();
    cam.modo = 'tercera';
    cam.yaw = Math.PI / 2;
    const vista = actualizarCamara(cam, { x: 1.26, z: 1.5 }, Math.PI / 2, 1 / 60, lab, false);
    assert(vista.posicion.x > 1, 'con el jugador a 0,26 del muro la cámara sigue fuera');
  }

  // Tercera persona: sin muro → distancia base (zoom lejos)
  {
    const lab = labAbierto(9, 9);
    const cam = crearEstadoCamara();
    cam.modo = 'tercera';
    cam.zoom = 0;
    cam.yaw = Math.PI / 2;
    const vista = actualizarCamara(cam, { x: 4.5, z: 4.5 }, Math.PI / 2, 1 / 60, lab, false);
    const distancia = Math.hypot(vista.posicion.x - 4.5, vista.posicion.z - 4.5);
    assert(cercano(distancia, DIST_BASE, 1e-6), 'sin obstáculos la cámara usa la distancia base');
  }

  // Tres niveles de zoom
  {
    const lab = labAbierto(9, 9);
    const cam = crearEstadoCamara();
    cam.modo = 'tercera';
    const medir = (zoom: 0 | 1 | 2) => {
      cam.zoom = zoom;
      const vista = actualizarCamara(cam, { x: 4.5, z: 4.5 }, Math.PI / 2, 1 / 60, lab, false);
      return { vista, distancia: Math.hypot(vista.posicion.x - 4.5, vista.posicion.z - 4.5) };
    };
    assert(cercano(medir(0).distancia, ZOOM_DISTANCIAS[0], 1e-6), 'zoom lejos = personaje entero');
    assert(cercano(medir(1).distancia, ZOOM_DISTANCIAS[1], 1e-6), 'zoom medio = cintura para arriba');
    const cerca = medir(2).vista;
    assert(cercano(cerca.posicion.x, 4.5) && cercano(cerca.posicion.y, ALTURA_NARIZ), 'zoom nariz = la cámara en la cabeza');
  }

  // Techo
  {
    const lab = labAbierto(9, 9);
    const cam = crearEstadoCamara();
    cam.modo = 'tercera';
    cam.zoom = 0;
    cam.pitch = -0.8;
    const vista = actualizarCamara(cam, { x: 4.5, z: 4.5 }, 0, 1 / 60, lab, false);
    assert(vista.posicion.y <= ALTURA_TECHO - MARGEN_TECHO + 1e-9, 'la cámara no supera el techo');
  }

  // Rueda
  {
    const cam = crearEstadoCamara();
    assert(cam.zoom === 1, 'el zoom nace en medio');
    cambiarZoom(cam, -1);
    assert(cam.zoom === 2, 'la rueda hacia arriba acerca');
    cambiarZoom(cam, 1);
    assert(cam.zoom === 1, 'la rueda hacia abajo aleja');
    cambiarZoom(cam, 1);
    assert(cam.zoom === 0, 'se puede alejar hasta el máximo');
    cambiarZoom(cam, 1);
    assert(cam.zoom === 0, 'el zoom no baja de lejos');
    cambiarZoom(cam, -1);
    cambiarZoom(cam, -1);
    assert(cam.zoom === 2, 'el zoom no sube de la nariz');
  }

  // Autoalineado
  {
    const lab = labAbierto(9, 9);
    const cam = crearEstadoCamara();
    cam.modo = 'tercera';
    cam.yaw = Math.PI / 2;
    actualizarMuchas(cam, 0, lab, 200, 1 / 60, true);
    assert(Math.abs(cam.yaw) < 0.01, 'el autoalineado acaba mirando al rumbo de avance');
  }

  // El ratón cancela el autoalineado
  {
    const lab = labAbierto(9, 9);
    const cam = crearEstadoCamara();
    cam.modo = 'tercera';
    cam.yaw = Math.PI / 2;
    mirar(cam, 10, 0, 0.01);
    const yawTrasRaton = cam.yaw;
    actualizarMuchas(cam, 0, lab, 30, 1 / 60, true);
    assert(cercano(cam.yaw, yawTrasRaton), 'mover el ratón cancela el autoalineado');
  }

  // Primera persona
  {
    const lab = labAbierto(9, 9);
    const cam = crearEstadoCamara();
    const vista = actualizarCamara(cam, { x: 4.5, z: 4.5 }, 0, 1 / 60, lab, false);
    assert(cercano(vista.posicion.y, ALTURA_OJO), 'la cámara de primera persona está a la altura del ojo');
    assert(cercano(vista.mira.y, ALTURA_OJO), 'con pitch 0 la mirada queda horizontal');
    assert(cercano(vista.posicion.x, 4.5) && cercano(vista.posicion.z, 4.5), 'la cámara sigue al jugador');
  }

  // Alternancia
  {
    const cam = crearEstadoCamara();
    assert(cam.modo === 'primera', 'la cámara nace en primera persona');
    alternarModo(cam);
    assert(cam.modo === 'tercera', 'alternar pasa a tercera persona');
    alternarModo(cam);
    assert(cam.modo === 'primera', 'alternar vuelve a primera persona');
  }

  console.log(`${ok}/${total} ok`);
}

main();
