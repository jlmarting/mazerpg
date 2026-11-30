import {
  codificarRLE,
  decodificarRLE,
  sanearSprite,
  hashSprite,
  bytesSprite,
  MAX_BYTES_SPRITE,
  PIXELES_SPRITE,
  type SpriteAvatar,
} from './avatarSprite';

/**
 * T1 (ronda 20261130a) — núcleo puro del sprite de avatar: RLE, saneado,
 * hash y límite. Rojo antes de implementar `avatarSprite.ts`.
 */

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

function pixeles(valor: number): Uint8Array {
  return new Uint8Array(PIXELES_SPRITE).fill(valor);
}

function frameDe(pixelesFrame: Uint8Array): { rle: string } {
  return { rle: codificarRLE(pixelesFrame) };
}

function spriteDe(frames: Record<string, { rle: string }>): SpriteAvatar {
  return { version: 1, ancho: 32, alto: 32, frames };
}

function main(): void {
  const solido = pixeles(3);
  assert(codificarRLE(solido).length > 0, 'un frame sólido se codifica');
  const vuelta = decodificarRLE(codificarRLE(solido));
  assert(vuelta !== null && vuelta.every((v) => v === 3), 'el frame sólido vuelve intacto');

  const damero = new Uint8Array(PIXELES_SPRITE);
  for (let i = 0; i < damero.length; i++) damero[i] = i % 2;
  const dameroVuelta = decodificarRLE(codificarRLE(damero));
  assert(dameroVuelta !== null, 'el damero decodifica');
  assert(dameroVuelta !== null && dameroVuelta.every((v, i) => v === (i % 2)), 'el damero vuelve intacto');

  const tramo = pixeles(1);
  tramo.fill(2, 300, 600);
  const tramoVuelta = decodificarRLE(codificarRLE(tramo));
  assert(tramoVuelta !== null && tramoVuelta[299] === 1 && tramoVuelta[300] === 2 && tramoVuelta[599] === 2 && tramoVuelta[600] === 1, 'los tramos largos se parten y reconstruyen');

  let lanzo = false;
  try { codificarRLE(new Uint8Array(10)); } catch { lanzo = true; }
  assert(lanzo, 'codificar un frame de tamaño incorrecto lanza');

  let lanzoIndice = false;
  try { codificarRLE(pixeles(16)); } catch { lanzoIndice = true; }
  assert(lanzoIndice, 'codificar un índice > 15 lanza');

  assert(decodificarRLE('') === null, 'RLE vacío es inválido');
  assert(decodificarRLE('***') === null, 'base64 corrupto es inválido');
  assert(decodificarRLE(btoa('\x01')) === null, 'RLE impar es inválido');
  assert(decodificarRLE(btoa('\x10\x01')) === null, 'índice 16 es inválido');
  assert(decodificarRLE(btoa('\x01\x00')) === null, 'run 0 es inválido');
  assert(decodificarRLE(btoa('\x01\x01')) === null, 'suma distinta de 1024 es inválida');

  const valido = frameDe(solido);
  const sprite = sanearSprite(spriteDe({ 'guerrero_m_idle_0': valido }));
  assert(sprite !== null && Object.keys(sprite.frames).length === 1, 'un sprite válido se conserva');

  const versionMala = { ...spriteDe({ 'guerrero_m_idle_0': valido }), version: 2 };
  assert(sanearSprite(versionMala) === null, 'una versión no soportada se descarta');
  assert(sanearSprite({ version: 1, ancho: 16, alto: 16, frames: {} }) === null, 'dimensiones distintas se descartan');
  assert(sanearSprite(spriteDe({ 'otro_nombre': valido })) === null, 'un frameKey fuera del contrato se descarta');
  assert(sanearSprite(spriteDe({ 'guerrero_m_idle_0': { rle: '***' } })) === null, 'un RLE corrupto se descarta');

  const mixto = sanearSprite(spriteDe({ 'guerrero_m_idle_0': valido, 'otro_nombre': valido }));
  assert(mixto !== null && Object.keys(mixto.frames).length === 1, 'se descarta el frame inválido y se conserva el válido');

  const dameroFrame = frameDe(damero);
  const gigante = spriteDe(
    Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`guerrero_m_walking_${i}`, dameroFrame])),
  );
  assert(bytesSprite(gigante) > MAX_BYTES_SPRITE, 'el sprite de prueba supera el límite');
  assert(sanearSprite(gigante) === null, 'un sprite por encima del límite se descarta');

  const h1 = hashSprite(sprite as SpriteAvatar);
  const h2 = hashSprite(sanearSprite(spriteDe({ 'guerrero_m_idle_0': valido })) as SpriteAvatar);
  assert(h1 === h2, 'el hash es estable para el mismo sprite');
  const h3 = hashSprite(sanearSprite(spriteDe({ 'guerrero_m_idle_0': frameDe(pixeles(4)) })) as SpriteAvatar);
  assert(h1 !== h3, 'el hash cambia con el contenido');

  assert(bytesSprite(sprite as SpriteAvatar) <= MAX_BYTES_SPRITE, 'un sprite válido cabe en el límite');

  console.log(`\n${ok}/${total} asserts OK`);
}

main();
