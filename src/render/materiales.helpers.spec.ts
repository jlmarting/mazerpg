import { TINTES, aoDeBase, campoAlturaLadrillo, normalDesdeAltura, tinteDeZona } from './materiales';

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
  const campo = campoAlturaLadrillo(32, 32);
  assert(campo.length === 32 * 32, 'el campo cubre todo el tile');
  assert(campo[0] === 0, 'la esquina superior izquierda es junta');
  assert(campo[12 * 32 + 12] === 1, 'el interior de un ladrillo es altura 1');
  assert(campo[8 * 32 + 8] === 0, 'la junta horizontal es altura 0');

  let alturas = new Set<number>();
  for (const v of campo) alturas.add(v);
  assert(alturas.size === 2 && alturas.has(0) && alturas.has(1), 'solo hay dos niveles de altura');

  const normal = normalDesdeAltura(campo, 32, 32);
  assert(normal.length === 32 * 32 * 4, 'el normal map tiene RGBA por texel');
  let alfasOk = true;
  let unitarias = true;
  for (let i = 0; i < normal.length; i += 4) {
    if (normal[i + 3] !== 255) alfasOk = false;
    const nx = normal[i] / 255 * 2 - 1;
    const ny = normal[i + 1] / 255 * 2 - 1;
    const nz = normal[i + 2] / 255 * 2 - 1;
    if (Math.abs(Math.hypot(nx, ny, nz) - 1) > 0.02) unitarias = false;
  }
  assert(alfasOk, 'el normal map es opaco');
  assert(unitarias, 'todas las normales son unitarias');

  // En una zona plana la normal mira hacia +Z (128,128,255).
  const plano = normalDesdeAltura(new Float32Array(16).fill(1), 4, 4);
  assert(plano[0] === 128 && plano[1] === 128 && plano[2] === 255, 'una altura plana da normal (0,0,1)');

  assert(aoDeBase(0, 0.85) === 0.5, 'la base del muro tiene AO fuerte');
  assert(cercano(aoDeBase(0.85, 0.85), 1), 'arriba del todo el AO desaparece');
  assert(cercano(aoDeBase(0.4, 0.85), 1), 'a partir del umbral el AO es 1');

  const a = tinteDeZona(0, 0, 42);
  const b = tinteDeZona(3, 3, 42);
  const c = tinteDeZona(0, 0, 42);
  assert(a === c, 'el tinte de zona es determinista');
  assert(TINTES.includes(a), 'el tinte sale de la paleta');
  assert(TINTES.includes(b), 'otra zona también sale de la paleta');

  const tinte = tinteDeZona(0, 0, 7);
  assert(tinte.r > 0 && tinte.r <= 1 && tinte.g > 0 && tinte.g <= 1 && tinte.b > 0 && tinte.b <= 1, 'los tintes están en [0,1]');

  console.log(`${ok}/${total} ok`);
}

main();
