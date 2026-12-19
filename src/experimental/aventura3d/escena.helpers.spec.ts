import { generarLaberinto, type Laberinto } from './laberinto';
import { celdasDeZona, construirEscena } from './escena';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) throw new Error(`FALLO: ${mensaje}`);
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function solidas(lab: Laberinto): number {
  let n = 0;
  for (const fila of lab.celdas) for (const celda of fila) if (!celda.esTransitable) n++;
  return n;
}

function main(): void {
  const lab = generarLaberinto({ semilla: 2026 });

  const totalSolidas = solidas(lab);
  let sumaPorZona = 0;

  for (const zona of [0, 1, 2, 3] as const) {
    const vista = celdasDeZona(lab, zona);
    assert(vista.length === lab.filas, `zona ${zona}: conserva las filas`);
    assert(vista[0].length === lab.columnas, `zona ${zona}: conserva las columnas`);

    let solidasDeLaZona = 0;
    let coherente = true;
    for (let f = 0; f < lab.filas; f++) {
      for (let c = 0; c < lab.columnas; c++) {
        const original = lab.celdas[f][c];
        const clon = vista[f][c];
        if (!original.esTransitable && lab.zonas[f][c] === zona) {
          solidasDeLaZona++;
          if (clon.esTransitable) coherente = false;
        } else if (!original.esTransitable) {
          if (!clon.esTransitable) coherente = false;
        } else if (!clon.esTransitable) {
          coherente = false;
        }
      }
    }
    assert(coherente, `zona ${zona}: solo quedan sólidas las celdas de su zona`);
    sumaPorZona += solidasDeLaZona;
  }

  assert(sumaPorZona === totalSolidas, 'las cuatro vistas reparten todas las celdas sólidas sin duplicarlas');

  const escena = construirEscena(lab);
  assert(escena.raiz.children.length >= 8, 'la escena tiene al menos suelo y muros por zona');

  let luces = 0;
  escena.raiz.traverse((nodo) => {
    if ((nodo as { isPointLight?: boolean }).isPointLight) luces++;
  });
  assert(luces <= 8, 'como máximo 8 luces puntuales');

  let mallas = 0;
  escena.raiz.traverse((nodo) => {
    if ((nodo as { isMesh?: boolean }).isMesh) mallas++;
  });
  assert(mallas >= 8, 'hay al menos ocho mallas (suelo y muro para cada zona)');
  escena.disposar();
  assert(escena.raiz.children.length === 0, 'disposar vacía la escena');

  console.log(`${ok}/${total} ok`);
}

main();
