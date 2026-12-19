/**
 * Ejecuta un único spec (`*.helpers.spec.ts`) sin pasar por toda la suite.
 *
 * Mismo resolvedor de esbuild que `scripts/test.mjs`: pnpm, npm o binario
 * directo. Uso:
 *
 *   npm run test:spec src/experimental/aventura3d/estado.helpers.spec.ts
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const raiz = resolve(fileURLToPath(new URL('..', import.meta.url)));

function resolverEsbuild() {
  const pnpm = join(raiz, 'node_modules', '.pnpm');
  if (existsSync(pnpm)) {
    for (const entrada of readdirSync(pnpm)) {
      if (!entrada.startsWith('esbuild@')) continue;
      const bin = join(pnpm, entrada, 'node_modules', 'esbuild', 'bin', 'esbuild');
      if (existsSync(bin)) return bin;
    }
  }
  const directo = join(raiz, 'node_modules', 'esbuild', 'bin', 'esbuild');
  if (existsSync(directo)) return directo;
  throw new Error('esbuild no encontrado en node_modules');
}

const argumento = process.argv[2];
if (!argumento) {
  console.error('uso: npm run test:spec <fichero.helpers.spec.ts>');
  process.exit(2);
}

const spec = resolve(argumento);
if (!existsSync(spec)) {
  console.error(`no existe el spec: ${spec}`);
  process.exit(2);
}

const esbuild = resolverEsbuild();
const tmp = mkdtempSync(join(tmpdir(), 'mazerpg-spec-'));
const salida = join(tmp, 'spec.mjs');

try {
  const bundle = spawnSync(
    esbuild,
    ['--bundle', spec, `--outfile=${salida}`, '--format=esm', '--platform=node', '--log-level=warning'],
    { stdio: 'inherit' },
  );
  if (bundle.status !== 0) process.exit(bundle.status ?? 1);

  const ejecucion = spawnSync(process.execPath, [salida], { stdio: 'inherit' });
  process.exit(ejecucion.status ?? 1);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
