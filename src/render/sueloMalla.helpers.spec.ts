import { construirSuelo } from './sueloMalla';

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

function main(): void {
  const todo = construirSuelo(2, 2, () => true);
  assert(todo.quads === 4, '2×2 celdas → 4 quads');
  assert(todo.posiciones.length === 4 * 4 * 3, 'cada quad aporta 4 vértices');
  assert(todo.indices.length === 4 * 6, 'cada quad aporta 2 triángulos');
  assert(todo.celdas.length === 4, 'un índice de celda por quad');
  assert(todo.celdas[0] === 0 && todo.celdas[3] === 3, 'celdas en orden fila*columnas+columna');

  assert(todo.normales[1] === 1 && todo.normales[0] === 0, 'la normal del suelo apunta hacia arriba');

  // Celda (1,1) en una rejilla 2×2: el cuarto quad, primer vértice.
  const base = 3 * 4;
  const uA = todo.uvs[(base + 0) * 2];
  const vA = todo.uvs[(base + 0) * 2 + 1];
  assert(Math.abs(uA - 0.5) < 1e-9, 'la esquina noroeste de (1,1) tiene u = 0,5');
  assert(Math.abs(vA - 0.5) < 1e-9, 'la esquina noroeste de (1,1) tiene v = 0,5 (canvas volcado)');

  const uC = todo.uvs[(base + 2) * 2];
  const vC = todo.uvs[(base + 2) * 2 + 1];
  assert(Math.abs(uC - 1) < 1e-9 && Math.abs(vC - 0) < 1e-9, 'la esquina sureste de (1,1) llega a u=1, v=0');

  // Posiciones: la celda (1,1) va de (1,0,1) a (2,0,2).
  const pxA = todo.posiciones[(base + 0) * 3];
  const pzA = todo.posiciones[(base + 0) * 3 + 2];
  assert(pxA === 1 && pzA === 1, 'la celda (1,1) empieza en x=1, z=1');
  const pxC = todo.posiciones[(base + 2) * 3];
  const pzC = todo.posiciones[(base + 2) * 3 + 2];
  assert(pxC === 2 && pzC === 2, 'la celda (1,1) termina en x=2, z=2');

  const parcial = construirSuelo(2, 2, (f, c) => f === 0 && c === 0);
  assert(parcial.quads === 1, 'incluir filtra celdas');
  assert(parcial.celdas[0] === 0, 'la celda incluida conserva su índice');

  const vacia = construirSuelo(2, 2, () => false);
  assert(vacia.quads === 0 && vacia.indices.length === 0, 'sin celdas → malla vacía');

  const grande = construirSuelo(80, 80, () => true);
  assert(grande.quads === 6400, 'nodo 80×80 → 6400 quads');
  assert(grande.posiciones.length === 6400 * 12, '80×80 no pierde vértices');
  assert(grande.uvs[0] === 0 && grande.uvs[1] === 1, 'la celda (0,0) arranca en u=0, v=1');

  assert(todo.esquinas.length === todo.posiciones.length / 3, 'cada vértice guarda su esquina');
  assert(todo.esquinas[0] === 0, 'la primera esquina es (0,0)');
  assert(todo.celdasVertice[0] === 0, 'el primer vértice pertenece a la celda 0');
  assert(todo.base.every((v) => v === 1), 'un suelo plano no tiene contrahuellas');

  const escalon = construirSuelo(2, 1, () => true, (f) => (f === 0 ? 0 : 0.3));
  assert(escalon.quads === 2, 'dos celdas en altura');
  assert(escalon.risers === 1, 'un cambio de altura genera una contrahuella');
  let ys = new Set<number>();
  for (let i = 1; i < escalon.posiciones.length; i += 3) ys.add(escalon.posiciones[i]);
  const maxY = Math.max(...Array.from(ys));
  assert(ys.has(0) && Math.abs(maxY - 0.3) < 1e-6, 'conviven los dos niveles');
  assert(Math.min(...escalon.base) < 1, 'la contrahuella es más oscura');

  const sinVecino = construirSuelo(2, 2, (f, c) => !(f === 0 && c === 0));
  assert(sinVecino.risers === 0, 'sin dos celdas incluidas no hay contrahuella');

  console.log(`${ok}/${total} ok`);
}

main();
