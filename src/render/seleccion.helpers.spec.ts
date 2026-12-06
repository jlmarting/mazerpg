import {
  CLAVE_RENDER,
  detectarWebGL2,
  guardarModoRender,
  modoDesdeUrl,
  resolverModoRender,
  type AlmacenRender,
} from './seleccion';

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

function mem(inicial: Record<string, string> = {}): AlmacenRender & { datos: Record<string, string> } {
  const datos = { ...inicial };
  return {
    datos,
    getItem: (clave: string) => (clave in datos ? datos[clave] : null),
    setItem: (clave: string, valor: string) => {
      datos[clave] = valor;
    },
  };
}

function main(): void {
  assert(resolverModoRender(mem(), '', () => true).modo === '2d', 'sin preferencia → 2d');
  assert(resolverModoRender(mem(), '', () => true).motivo === 'defecto', 'sin preferencia → motivo defecto');

  assert(resolverModoRender(mem({ [CLAVE_RENDER]: '3d' }), '', () => true).modo === '3d', 'ajuste 3d');
  assert(resolverModoRender(mem({ [CLAVE_RENDER]: '3d' }), '', () => true).motivo === 'ajuste', 'ajuste 3d → motivo ajuste');

  assert(resolverModoRender(mem({ [CLAVE_RENDER]: '3d' }), '?render=2d', () => true).modo === '2d', 'la URL gana al ajuste');
  assert(resolverModoRender(mem({ [CLAVE_RENDER]: '3d' }), '?render=2d', () => true).motivo === 'url', 'la URL gana → motivo url');

  assert(resolverModoRender(mem({ [CLAVE_RENDER]: '3d' }), '', () => false).modo === '2d', 'sin webgl2 → 2d');
  assert(resolverModoRender(mem({ [CLAVE_RENDER]: '3d' }), '', () => false).motivo === 'sin-webgl2', 'sin webgl2 → motivo sin-webgl2');

  assert(resolverModoRender(mem({ [CLAVE_RENDER]: 'basura' }), '', () => true).modo === '2d', 'valor inválido → 2d');
  assert(resolverModoRender(mem({ [CLAVE_RENDER]: 'basura' }), '', () => true).motivo === 'valor-invalido', 'valor inválido → motivo valor-invalido');

  assert(resolverModoRender(mem({ [CLAVE_RENDER]: 'basura' }), '?render=3d', () => true).modo === '3d', 'URL válida gana aunque el ajuste sea basura');
  assert(resolverModoRender(null, '?render=3d', () => true).modo === '3d', 'sin almacén, la URL manda');

  assert(modoDesdeUrl('https://juego/x?foo=1&render=3d') === '3d', 'modoDesdeUrl lee entre parámetros');
  assert(modoDesdeUrl('?render=3D') === null, 'modoDesdeUrl es estricto con mayúsculas');
  assert(modoDesdeUrl('') === null, 'modoDesdeUrl sin URL → null');
  assert(modoDesdeUrl('?render=') === null, 'modoDesdeUrl sin valor → null');

  const almacen = mem();
  guardarModoRender(almacen, '3d');
  assert(almacen.datos[CLAVE_RENDER] === '3d', 'guardarModoRender persiste la preferencia');
  guardarModoRender(null, '3d');

  assert(detectarWebGL2() === false, 'sin DOM no hay WebGL2 (entorno node)');

  console.log(`${ok}/${total} ok`);
}

main();
