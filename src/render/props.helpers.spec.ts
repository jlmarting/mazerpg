import { propsDeCelda, propsDeNodo } from './props';
import { Celda } from '../world/Celda';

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

function celda(extra: Partial<Celda> = {}): Celda {
  const c = new Celda(0, 0);
  c.esTransitable = true;
  Object.assign(c, extra);
  return c;
}

function tipos(props: Array<{ tipo: string }>): string[] {
  return props.map((p) => p.tipo).sort();
}

function main(): void {
  assert(propsDeCelda(celda(), 0, 0, 'dungeon').length === 0, 'una celda vacía no genera props');

  const cofre = propsDeCelda(celda({ cofre: 'hierro' }), 2, 3, 'dungeon');
  assert(tipos(cofre).join(',') === 'cofre', 'un cofre genera su prop');
  assert(cofre[0].fila === 2 && cofre[0].columna === 3, 'el prop conserva la celda');

  const abierto = propsDeCelda(celda({ cofre: 'hierro', cofreAbierto: true }), 0, 0, 'dungeon');
  assert(abierto[0].abierto === true, 'el cofre abierto se marca');

  assert(tipos(propsDeCelda(celda({ esSalida: true }), 0, 0, 'dungeon')).join(',') === 'salida', 'la salida genera prop');
  assert(tipos(propsDeCelda(celda({ esPortal: true }), 0, 0, 'casa')).join(',') === 'portal', 'el portal genera prop');
  assert(tipos(propsDeCelda(celda({ tipoEscenario: 'puerta' }), 0, 0, 'casa')).join(',') === 'puerta', 'la puerta genera prop');

  const muroCampo = celda({ esTransitable: false });
  assert(tipos(propsDeCelda(muroCampo, 0, 0, 'campo')).join(',') === 'arbol', 'en campo, un bloque es árbol');

  const muroExterior = celda({ esTransitable: false });
  const exterior = tipos(propsDeCelda(muroExterior, 0, 0, 'exterior'));
  assert(exterior.length === 1 && (exterior[0] === 'arbol' || exterior[0] === 'roca'), 'en exterior, árbol o roca');

  assert(propsDeCelda(celda({ esTransitable: false }), 0, 0, 'dungeon').length === 0, 'en mazmorra los muros son geometría, no props');

  const agua = celda({ esTransitable: false, tipoTerreno: 'agua' });
  assert(propsDeCelda(agua, 0, 0, 'exterior').length === 0, 'el agua no genera props');

  const conCofreYAgua = celda({ esTransitable: false, cofre: 'acero' });
  assert(tipos(propsDeCelda(conCofreYAgua, 0, 0, 'campo')).join(',') === 'cofre', 'una celda con cofre no se convierte en árbol');

  const muelles = celda({ esTransitable: false, mueble: 'mesa' });
  const propMueble = propsDeCelda(muelles, 0, 0, 'casa');
  assert(propMueble.length === 1 && propMueble[0].tipo === 'mueble', 'un mueble se emite como prop propio');
  assert(propMueble[0].clase === 'mesa', 'el prop del mueble lleva su clase');
  assert(!propMueble.some((p) => p.tipo === 'arbol' || p.tipo === 'roca'), 'un mueble no se convierte en árbol');
  assert(
    propsDeCelda(celda({ esTransitable: false, mueble: 'cama' }), 0, 0, 'dungeon').some((p) => p.tipo === 'mueble'),
    'el mueble se emite en cualquier tema',
  );

  const mapa: Celda[][] = [
    [celda({ esTransitable: false }), celda({ esSalida: true }), celda()],
    [celda({ cofre: 'hierro' }), celda(), celda({ esTransitable: false })],
  ];  const props = propsDeNodo(mapa, 2, 3, 'campo');
  const conteo = tipos(props);
  assert(conteo.filter((t) => t === 'arbol').length === 2, 'propsDeNodo recorre todo el nodo (2 árboles)');
  assert(conteo.includes('cofre') && conteo.includes('salida'), 'propsDeNodo conserva cofre y salida');

  const variantes = props.filter((p) => p.tipo === 'arbol').map((p) => p.variante);
  assert(variantes.every((v) => v >= 0 && v <= 1), 'la variante es determinista en [0,1]');

  const propTejado = propsDeCelda(celda({ esTransitable: false, fachada: 'tejado' }), 1, 1, 'exterior');
  assert(propTejado.some((p) => p.tipo === 'fachada' && p.clase === 'tejado'), 'el tejado emite prop fachada');
  const propPuerta = propsDeCelda(celda({ esTransitable: false, fachada: 'puerta' }), 1, 1, 'exterior');
  assert(propPuerta.some((p) => p.tipo === 'fachada' && p.clase === 'puerta'), 'la puerta emite prop fachada');
  assert(
    !propsDeCelda(celda({ esTransitable: false, fachada: 'muro' }), 1, 1, 'exterior').some((p) => p.tipo === 'arbol'),
    'la fachada no se convierte en árbol',
  );

  console.log(`${ok}/${total} ok`);
}

main();
