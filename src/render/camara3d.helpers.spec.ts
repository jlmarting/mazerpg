import {
  DIST_BASE,
  PITCH,
  celdaAPosicion,
  centroDeVista,
  distanciaDeZoom,
  posicionCamara,
  acotarPitch,
  PITCH_MIN,
  PITCH_MAX,
} from './camara3d';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) {
    throw new Error(`FALLO: ${mensaje}`);
  }
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function cercano(a: number, b: number, eps = 1e-9): boolean {
  return Math.abs(a - b) <= eps;
}

function main(): void {
  assert(distanciaDeZoom(1) === DIST_BASE, 'zoom 1 → distancia base');
  assert(distanciaDeZoom(2) === DIST_BASE / 2, 'zoom 2 → mitad de distancia');
  assert(distanciaDeZoom(0.5) === DIST_BASE * 2, 'zoom 0,5 → doble de distancia');
  assert(distanciaDeZoom(0) === DIST_BASE, 'zoom 0 → distancia base (inválido)');
  assert(distanciaDeZoom(Number.NaN) === DIST_BASE, 'zoom NaN → distancia base');
  assert(distanciaDeZoom(-3) === DIST_BASE, 'zoom negativo → distancia base');

  const p = celdaAPosicion(10, 20);
  assert(p.x === 20.5 && p.y === 0 && p.z === 10.5, 'celda (10,20) → centro (20.5, 0, 10.5)');
  const pn = celdaAPosicion(10, 20, { df: 80, dc: -9 });
  assert(pn.x === 11.5 && pn.z === 90.5, 'el transform del nodo desplaza la celda');

  const c = centroDeVista({ colOffset: 0.5, filaOffset: 0.5 }, 1280, 800, 60, 100, 32);
  assert(cercano(c.x, 20.5), 'centro de vista horizontal = 20.5 con offset 0,5 y 40 celdas');
  assert(cercano(c.z, 10.5), 'centro de vista vertical descuenta las bandas de UI');

  const cam = posicionCamara({ x: 20.5, z: 10.5 }, 1);
  assert(cercano(cam.x, 20.5), 'la cámara comparte x con el objetivo (yaw 0)');
  assert(cercano(cam.z, 10.5 + DIST_BASE * Math.cos(PITCH)), 'la cámara está al sur del objetivo');
  assert(cercano(cam.y, DIST_BASE * Math.sin(PITCH)), 'la cámara se eleva según PITCH');
  assert(cam.y > 0 && cam.z > 10.5, 'la cámara mira desde arriba y desde atrás');

  const cam2 = posicionCamara({ x: 0, z: 0 }, 2);
  assert(cercano(cam2.y, (DIST_BASE / 2) * Math.sin(PITCH)), 'zoom 2 acerca la cámara');

  const este = posicionCamara({ x: 10, z: 10 }, 1, Math.PI / 2);
  assert(cercano(este.x, 10 + DIST_BASE * Math.cos(PITCH)), 'yaw 90° pone la cámara al este');
  assert(cercano(este.z, 10), 'yaw 90° deja la cámara a la altura del objetivo');

  assert(acotarPitch(0) === PITCH_MIN, 'pitch por debajo del mínimo se acota');
  assert(acotarPitch(Math.PI) === PITCH_MAX, 'pitch por encima del máximo se acota');
  assert(acotarPitch(Number.NaN) === PITCH, 'pitch inválido → inclinación por defecto');

  console.log(`${ok}/${total} ok`);
}

main();
