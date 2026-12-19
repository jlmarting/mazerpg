import { generarLaberinto } from './laberinto';
import { ESTILOS, lucesCercanas, propsDeZona } from './zonas';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) throw new Error(`FALLO: ${mensaje}`);
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function main(): void {
  assert(ESTILOS.length === 4, 'hay cuatro estilos de zona');
  assert(new Set(ESTILOS.map((e) => e.nombre)).size === 4, 'los cuatro nombres son distintos');
  assert(ESTILOS.every((e, i) => e.id === i), 'los ids de estilo son 0..3');

  for (let a = 0; a < ESTILOS.length; a++) {
    for (let b = a + 1; b < ESTILOS.length; b++) {
      const A = ESTILOS[a];
      const B = ESTILOS[b];
      const iguales =
        (A.pared.color === B.pared.color ? 1 : 0) +
        (A.niebla.color === B.niebla.color ? 1 : 0) +
        (A.pared.textura === B.pared.textura ? 1 : 0) +
        (A.suelo.color === B.suelo.color ? 1 : 0);
      assert(iguales <= 2, `las zonas ${a} y ${b} se distinguen en al menos dos señales`);
    }
  }

  const lab = generarLaberinto({ semilla: 2026 });

  for (const estilo of ESTILOS) {
    const props = propsDeZona(lab, estilo.id);
    assert(props.every((p) => !lab.celdas[p.fila][p.columna].esTransitable), `zona ${estilo.id}: los props van en celdas sólidas`);
    assert(
      props.every((p) => {
        const vecinos = [
          [p.fila - 1, p.columna],
          [p.fila + 1, p.columna],
          [p.fila, p.columna - 1],
          [p.fila, p.columna + 1],
        ] as const;
        return vecinos.some(([f, c]) => f >= 0 && c >= 0 && f < lab.filas && c < lab.columnas && lab.celdas[f][c].esTransitable);
      }),
      `zona ${estilo.id}: cada prop toca un pasillo`,
    );
    assert(props.every((p) => estilo.props.includes(p.tipo)), `zona ${estilo.id}: los tipos pertenecen a su catálogo`);
    assert(props.length > 0, `zona ${estilo.id}: hay props`);

    const otra = propsDeZona(lab, estilo.id);
    assert(
      JSON.stringify(props) === JSON.stringify(otra),
      `zona ${estilo.id}: la colocación es determinista`,
    );
  }

  const luces = lucesCercanas(lab, { x: 1.5, z: 1.5 }, 8);
  assert(luces.length <= 8, 'como máximo se encienden ocho luces');
  let ordenadas = true;
  for (let i = 1; i < luces.length; i++) {
    const a = Math.hypot(luces[i - 1].fila + 0.5 - 1.5, luces[i - 1].columna + 0.5 - 1.5);
    const b = Math.hypot(luces[i].fila + 0.5 - 1.5, luces[i].columna + 0.5 - 1.5);
    if (a > b + 1e-9) ordenadas = false;
  }
  assert(ordenadas, 'las luces se ordenan por distancia');

  console.log(`${ok}/${total} ok`);
}

main();
