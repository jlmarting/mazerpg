/**
 * Materiales de muro para el 3D: ladrillo procedural con mapa de normales
 * derivado de su propio campo de altura, más tintes de zona (paletas).
 *
 * Todo se genera en runtime: no hay pipeline de arte nuevo y el pixel-art
 * sigue siendo la referencia. El albedo es neutro y el color real lo pone el
 * vértice (tinte de zona × sombra de cara × AO de base × niebla).
 */

export interface Tinte {
  r: number;
  g: number;
  b: number;
}

export const TINTES: Tinte[] = [
  { r: 0.86, g: 0.90, b: 1.0 }, // piedra fría
  { r: 0.82, g: 1.0, b: 0.74 }, // musgo
  { r: 1.0, g: 0.9, b: 0.68 }, // arenisca
  { r: 0.95, g: 0.82, b: 0.88 }, // piedra rojiza
];

/** Semilla estable a partir de un texto (id de nodo). */
export function semillaDeTexto(texto: string): number {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Tinte determinista por zona (bloques de 12×12 celdas). */
export function tinteDeZona(fila: number, columna: number, semilla: number): Tinte {
  const zf = Math.floor(fila / 12);
  const zc = Math.floor(columna / 12);
  let h = (zf * 73856093) ^ (zc * 19349663) ^ (semilla * 83492791);
  h = Math.abs(h);
  return TINTES[h % TINTES.length];
}

/**
 * Campo de altura del ladrillo: 1 en el ladrillo, 0 en la junta. Hiladas de
 * 8 px con desplazamiento alterno.
 */
export function campoAlturaLadrillo(ancho: number, alto: number, alturaLadrillo = 8, anchoLadrillo = 16): Float32Array {
  const campo = new Float32Array(ancho * alto);
  const junta = 1;
  for (let y = 0; y < alto; y++) {
    const fila = Math.floor(y / alturaLadrillo);
    const offset = fila % 2 === 0 ? 0 : Math.floor(anchoLadrillo / 2);
    for (let x = 0; x < ancho; x++) {
      const enJuntaVertical = (x + offset) % anchoLadrillo < junta;
      const enJuntaHorizontal = y % alturaLadrillo < junta;
      campo[y * ancho + x] = enJuntaVertical || enJuntaHorizontal ? 0 : 1;
    }
  }
  return campo;
}

/** Normal map (RGBA) desde un campo de altura, por diferencias centrales. */
export function normalDesdeAltura(
  altura: Float32Array,
  ancho: number,
  alto: number,
  fuerza = 2.2,
): Uint8ClampedArray {
  const datos = new Uint8ClampedArray(ancho * alto * 4);
  const en = (x: number, y: number) => altura[((y + alto) % alto) * ancho + ((x + ancho) % ancho)];
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const dx = (en(x + 1, y) - en(x - 1, y)) * fuerza;
      const dy = (en(x, y + 1) - en(x, y - 1)) * fuerza;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const largo = Math.hypot(nx, ny, nz) || 1;
      const i = (y * ancho + x) * 4;
      datos[i] = Math.round((nx / largo * 0.5 + 0.5) * 255);
      datos[i + 1] = Math.round((ny / largo * 0.5 + 0.5) * 255);
      datos[i + 2] = Math.round((nz / largo * 0.5 + 0.5) * 255);
      datos[i + 3] = 255;
    }
  }
  return datos;
}

/** Oscurecimiento de la base del muro (AO barato por vértice). */
export function aoDeBase(y: number, alturaMuro: number, base = 0.5): number {
  const t = Math.min(1, Math.max(0, y / Math.max(0.01, alturaMuro * 0.35)));
  return base + (1 - base) * t;
}

/** Genera el albedo neutro del ladrillo (canvas). */
export function crearAlbedoLadrillo(ancho = 32, alto = 32, semilla = 7): HTMLCanvasElement {
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d')!;
  const campo = campoAlturaLadrillo(ancho, alto);
  const imagen = ctx.createImageData(ancho, alto);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4;
      const altura = campo[y * ancho + x];
      const ruido = ((x * 31 + y * 17 + semilla * 13) % 11) / 11;
      if (altura === 0) {
        imagen.data[i] = 96;
        imagen.data[i + 1] = 98;
        imagen.data[i + 2] = 102;
      } else {
        const v = 148 + Math.floor(ruido * 20);
        imagen.data[i] = v;
        imagen.data[i + 1] = v + 2;
        imagen.data[i + 2] = v + 6;
      }
      imagen.data[i + 3] = 255;
    }
  }
  ctx.putImageData(imagen, 0, 0);
  return lienzo;
}

/** Piedra lisa para las tapas de los muros (sin ladrillo). */
export function crearAlbedoPiedraLisa(ancho = 32, alto = 32, semilla = 3): HTMLCanvasElement {
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d')!;
  ctx.fillStyle = '#6a6f76';
  ctx.fillRect(0, 0, ancho, alto);
  const imagen = ctx.getImageData(0, 0, ancho, alto);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4;
      const n = ((x * 37 + y * 61 + semilla * 17) % 13) / 13;
      const v = 98 + Math.floor(n * 16);
      imagen.data[i] = v;
      imagen.data[i + 1] = v + 3;
      imagen.data[i + 2] = v + 8;
      imagen.data[i + 3] = 255;
    }
  }
  ctx.putImageData(imagen, 0, 0);
  // Un par de grietas deterministas.
  ctx.strokeStyle = 'rgba(40,44,50,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(5 + semilla % 7, 0);
  ctx.lineTo(12 + semilla % 5, 18);
  ctx.lineTo(9, 32);
  ctx.stroke();
  return lienzo;
}

/** Genera el canvas del normal map del ladrillo. */
export function crearNormalLadrillo(ancho = 32, alto = 32): HTMLCanvasElement {
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d')!;
  const campo = campoAlturaLadrillo(ancho, alto);
  const datos = normalDesdeAltura(campo, ancho, alto);
  const imagen = ctx.createImageData(ancho, alto);
  imagen.data.set(datos);
  ctx.putImageData(imagen, 0, 0);
  return lienzo;
}
