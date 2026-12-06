import { Celda } from './Celda';
import { GestorMundo } from './GestorMundo';
import type { ConectorMundo, DeltaMundo, NodoMundo } from './mundo';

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

function assertLanza(fn: () => void, mensaje: string): void {
  total++;
  let lanzo = false;
  try {
    fn();
  } catch {
    lanzo = true;
  }
  if (!lanzo) {
    throw new Error(`FALLO: ${mensaje}`);
  }
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function crearNodoTest(
  id: string,
  padreId: string | null,
  filas: number,
  columnas: number,
  transitable: boolean,
): NodoMundo {
  const celdas: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    celdas[f] = [];
    for (let c = 0; c < columnas; c++) {
      const celda = new Celda(f, c);
      celda.esTransitable = transitable;
      celdas[f][c] = celda;
    }
  }
  return {
    id,
    padreId,
    transform: { df: 0, dc: 0 },
    filas,
    columnas,
    tipo: 'mazmorra',
    gen: { nombre: 'mazmorra', version: 1, seed: 3, params: {} },
    celdas,
    ownerId: null,
  };
}

function mapasIguales(a: Celda[][], b: Celda[][]): boolean {
  if (a.length !== b.length) return false;
  for (let f = 0; f < a.length; f++) {
    if (a[f].length !== b[f].length) return false;
    for (let c = 0; c < a[f].length; c++) {
      if (a[f][c].esTransitable !== b[f][c].esTransitable) return false;
    }
  }
  return true;
}

function conectorBase(overrides: Partial<ConectorMundo>): ConectorMundo {
  return {
    id: 'con-1',
    tipo: 'portal',
    nodoOrigenId: 'raiz',
    filaO: 1,
    columnaO: 1,
    nodoDestinoId: 'nodo-2',
    filaD: 2,
    columnaD: 2,
    housingOwnerId: null,
    ...overrides,
  };
}

function tieneSalida(celdas: Celda[][], fila: number, columna: number): boolean {
  const celda = celdas[fila][columna];
  if (!celda || !celda.esTransitable) return false;
  if (fila > 0 && !celda.muros.superior && celdas[fila - 1][columna].esTransitable) return true;
  if (fila + 1 < celdas.length && !celda.muros.inferior && celdas[fila + 1][columna].esTransitable) return true;
  if (columna > 0 && !celda.muros.izquierdo && celdas[fila][columna - 1].esTransitable) return true;
  if (columna + 1 < celdas[fila].length && !celda.muros.derecho && celdas[fila][columna + 1].esTransitable) return true;
  return false;
}

function main(): void {
  const gestor = new GestorMundo();

  const raiz = gestor.crearMundoInicial(
    { nombre: 'mazmorra', version: 1, seed: 42, params: {} },
    10,
    10,
  );
  assert(raiz.padreId === null, 'crearMundoInicial devuelve raíz con padreId null');
  assert(
    raiz.celdas.length === 10 && raiz.celdas[0].length === 10,
    'crearMundoInicial devuelve celdas no-vacías con las dimensiones pedidas',
  );
  assert(gestor.nodoActivoId === raiz.id, 'crearMundoInicial fija el nodo activo a la raíz');
  assert(gestor.obtenerNodoActivo() === raiz, 'obtenerNodoActivo devuelve la raíz');
  assert(gestor.obtenerCeldas() === raiz.celdas, 'obtenerCeldas delega en el nodo activo');

  // Nodo destino ya materializado en el mundo + conector hacia él
  const destino = crearNodoTest('nodo-2', raiz.id, 8, 8, true);
  gestor.mundo.set(destino.id, destino);
  const conector = conectorBase({ id: 'con-1', nodoOrigenId: raiz.id, nodoDestinoId: destino.id });
  gestor.registrarConector(conector);
  assert(gestor.conectorEn(1, 1) === conector, 'conectorEn localiza el conector por celda de origen');
  assert(gestor.conectorEn(0, 0) === null, 'conectorEn devuelve null en celda sin conector');
  assert(gestor.conectorEn(99, 99) === null, 'conectorEn devuelve null fuera de rango');

  const aparicion = gestor.atravesar(conector.id);
  assert(aparicion.nodo === destino, 'atravesar devuelve el nodo destino');
  assert(gestor.nodoActivoId === destino.id, 'atravesar conmuta el nodo activo al destino');
  assert(gestor.obtenerNodoActivo() === destino, 'obtenerNodoActivo refleja el destino tras atravesar');
  assert(
    aparicion.fila === 2 && aparicion.columna === 2,
    'atravesar devuelve las coordenadas de aparición del conector',
  );
  assert(
    destino.celdas[2][2].esTransitable === true,
    'atravesar garantiza una aparición transitable',
  );
  assert(
    tieneSalida(destino.celdas, 2, 2),
    'la aparición no queda sellada: tiene un muro abierto hacia celda transitable',
  );
  assert(gestor.obtenerCeldas() === destino.celdas, 'obtenerCeldas sigue al nodo activo tras atravesar');

  // Conmutación de vuelta
  const conectorVuelta = conectorBase({
    id: 'con-vuelta',
    nodoOrigenId: destino.id,
    filaO: 2,
    columnaO: 2,
    nodoDestinoId: raiz.id,
    filaD: 1,
    columnaD: 1,
  });
  gestor.registrarConector(conectorVuelta);
  const vuelta = gestor.atravesar(conectorVuelta.id);
  assert(vuelta.nodo === raiz, 'atravesar de vuelta devuelve la raíz');
  assert(gestor.nodoActivoId === raiz.id, 'atravesar de vuelta conmuta el nodo activo');
  assert(raiz.celdas[1][1].esTransitable === true, 'la aparición de vuelta queda transitable');

  // Errores de programación
  assertLanza(() => gestor.atravesar('inexistente'), 'atravesar con id desconocido lanza');
  const gestorVacio = new GestorMundo();
  gestorVacio.nodoActivoId = 'fantasma';
  assertLanza(() => gestorVacio.obtenerNodoActivo(), 'obtenerNodoActivo lanza si el nodo no existe');

  // conectorEn es defensivo: sin nodo activo devuelve null en vez de lanzar (retrocompat)
  const gestorSinNodo = new GestorMundo();
  assert(gestorSinNodo.conectorEn(0, 0) === null, 'conectorEn sin nodo activo devuelve null');
  assert(gestorSinNodo.conectorEn(99, 99) === null, 'conectorEn sin nodo activo fuera de rango devuelve null');
  assertLanza(() => gestorSinNodo.obtenerCeldas(), 'obtenerCeldas sigue lanzando sin nodo activo');

  // Destino fuera de rango: se rechaza (lanza), no se devuelve un spawn inválido
  const conectorFuera = conectorBase({
    id: 'con-fuera',
    nodoOrigenId: raiz.id,
    filaO: 1,
    columnaO: 1,
    nodoDestinoId: destino.id,
    filaD: 999,
    columnaD: 0,
  });
  gestor.registrarConector(conectorFuera);
  gestor.nodoActivoId = raiz.id;
  assertLanza(
    () => gestor.atravesar('con-fuera'),
    'atravesar rechaza una aparición fuera de rango',
  );
  assert(
    gestor.nodoActivoId === raiz.id,
    'tras rechazar una aparición inválida el nodo activo no cambia',
  );

  // Fuera de rango en destino NO materializado: no deja nodo huérfano
  const gestorLeak = new GestorMundo();
  const raizLeak = gestorLeak.crearMundoInicial(
    { nombre: 'mazmorra', version: 1, seed: 9, params: {} },
    10,
    10,
  );
  gestorLeak.registrarConector(
    conectorBase({
      id: 'con-leak',
      nodoOrigenId: raizLeak.id,
      nodoDestinoId: 'nodo-leak',
      filaD: 50,
      columnaD: 0,
    }),
  );
  assertLanza(
    () => gestorLeak.atravesar('con-leak'),
    'atravesar rechaza una aparición fuera de rango antes de materializar',
  );
  assert(
    gestorLeak.mundo.get('nodo-leak') === undefined,
    'no queda nodo huérfano materializado tras rechazar la aparición',
  );

  // registrarConector conserva sin ruido los conectores cuyo origen aún no
  // está en el mundo (el invitado los recibe antes que las casas).
  const gestorWarn = new GestorMundo();
  const warns: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: any[]) => {
    warns.push(args.map((a) => String(a)).join(' '));
  };
  const conectorSinOrigen = conectorBase({ id: 'con-sin-origen', nodoOrigenId: 'ausente', nodoDestinoId: 'x' });
  gestorWarn.registrarConector(conectorSinOrigen);
  console.warn = originalWarn;
  assert(
    warns.length === 0 && gestorWarn.conectores.get('con-sin-origen') === conectorSinOrigen,
    'registrarConector conserva el conector sin origen y no ensucia la consola',
  );

  // Materialización perezosa: destino ausente => generarNodo determinista
  const crearGestorLazily = (): GestorMundo => {
    const g = new GestorMundo();
    const r = g.crearMundoInicial(
      { nombre: 'mazmorra', version: 1, seed: 7, params: {} },
      20,
      20,
    );
    g.registrarConector(
      conectorBase({
        id: 'portal-lazy-1',
        nodoOrigenId: r.id,
        filaO: 3,
        columnaO: 4,
        nodoDestinoId: 'zona-nueva',
        filaD: 5,
        columnaD: 6,
      }),
    );
    return g;
  };

  const gA = crearGestorLazily();
  const resA = gA.atravesar('portal-lazy-1');
  assert(resA.nodo.id === 'zona-nueva', 'atravesar materializa el nodo destino ausente');
  assert(resA.nodo.padreId === 'raiz', 'el nodo materializado cuelga del origen (padreId)');
  assert(
    resA.nodo.filas === 20 && resA.nodo.columnas === 20,
    'el nodo materializado hereda las dimensiones del origen',
  );
  assert(
    resA.nodo.celdas[5][6].esTransitable === true,
    'la aparición del nodo materializado es transitable',
  );
  assert(
    tieneSalida(resA.nodo.celdas, 5, 6),
    'la aparición del nodo materializado no queda sellada (muro abierto a celda transitable)',
  );

  const gB = crearGestorLazily();
  const resB = gB.atravesar('portal-lazy-1');
  assert(
    mapasIguales(resA.nodo.celdas, resB.nodo.celdas),
    'la materialización perezosa es determinista para el mismo conector',
  );
  assert(
    resA.nodo.gen.seed !== 7,
    'la semilla del nodo materializado deriva de la del origen (no la repite)',
  );

  // Nodo ya materializado no se regenera al atravesar dos veces
  const mapaAntes = resA.nodo.celdas[0][0].esTransitable;
  gA.atravesar('portal-lazy-1');
  assert(
    gA.obtenerNodoActivo() === resA.nodo && resA.nodo.celdas[0][0].esTransitable === mapaAntes,
    'atravesar reutiliza el nodo ya materializado sin regenerarlo',
  );

  // Fase 2: política puedeEditarNodo probada — delta de visitante en nodo personal
  const gestorCasa = new GestorMundo();
  const casaVisitada = crearNodoTest('casa-visit', null, 5, 5, false);
  casaVisitada.tipo = 'personal';
  casaVisitada.ownerId = 'dueno-1';
  gestorCasa.mundo.set(casaVisitada.id, casaVisitada);
  gestorCasa.nodoActivoId = casaVisitada.id;

  const deltaVisita: DeltaMundo = {
    fmt: 1,
    nodoId: 'casa-visit',
    fila: 2,
    columna: 2,
    autoria: 'visita-1',
    tick: 1,
    cambio: { tipo: 'cavar' },
  };
  assert(
    gestorCasa.aplicarDelta(deltaVisita) === false,
    'delta de visitante (autoria != ownerId) sobre nodo personal se rechaza',
  );
  assert(
    casaVisitada.celdas[2][2].esTransitable === false,
    'la celda del nodo personal no queda cavada por el visitante',
  );

  const deltaDueno: DeltaMundo = { ...deltaVisita, autoria: 'dueno-1', tick: 2 };
  assert(
    gestorCasa.aplicarDelta(deltaDueno) === true,
    'el dueño sí puede aplicar deltas sobre su nodo personal',
  );
  assert(
    casaVisitada.celdas[2][2].esTransitable === true,
    'el cavar del dueño se aplica en su nodo personal',
  );

  // F3: reconstrucción de conectores desde deltas persistidos (idempotente)
  const gestorRecon = new GestorMundo();
  const raizRecon = gestorRecon.crearMundoInicial(
    { nombre: 'mazmorra', version: 1, seed: 11, params: {} },
    10,
    10,
  );
  const destinoRecon = crearNodoTest('nodo-recon', raizRecon.id, 10, 10, true);
  gestorRecon.mundo.set(destinoRecon.id, destinoRecon);
  const conectorRecon = conectorBase({
    id: 'con-recon',
    tipo: 'salida',
    nodoOrigenId: raizRecon.id,
    filaO: 5,
    columnaO: 9,
    nodoDestinoId: destinoRecon.id,
    filaD: 5,
    columnaD: 0,
  });
  const deltaRecon: DeltaMundo = {
    fmt: 1,
    nodoId: raizRecon.id,
    fila: 5,
    columna: 9,
    autoria: 'L1',
    tick: 1,
    cambio: { tipo: 'conector', accion: 'añadir', conector: conectorRecon },
  };
  gestorRecon.reconstruirConectoresDesdeDeltas(raizRecon.id, [deltaRecon]);
  assert(
    gestorRecon.conectores.has(conectorRecon.id) &&
      gestorRecon.conectorEn(5, 9) === conectorRecon,
    'reconstruirConectoresDesdeDeltas registra el conector y su celda',
  );
  assert(
    conectorRecon.lado === 'este' && destinoRecon.transform.dc === 10,
    'el conector persistido sin lado se infiere como costura y coloca el destino',
  );
  const conectoresAntes = gestorRecon.conectores.size;
  gestorRecon.reconstruirConectoresDesdeDeltas(raizRecon.id, [deltaRecon]);
  assert(
    gestorRecon.conectores.size === conectoresAntes,
    'reconstruirConectoresDesdeDeltas es idempotente por id',
  );
  const deltaQuitar: DeltaMundo = {
    ...deltaRecon,
    tick: 2,
    cambio: { tipo: 'conector', accion: 'quitar', conector: conectorRecon },
  };
  gestorRecon.reconstruirConectoresDesdeDeltas(raizRecon.id, [deltaQuitar]);
  assert(
    !gestorRecon.conectores.has(conectorRecon.id),
    'un delta quitar elimina el conector de la memoria del gestor',
  );

  // Fix housing: el invitado (origen espejo 'remoto') cruza a su casa con el
  // nodo provisto por el llamador; sin él, el generador remoto se rechaza sin
  // dejar nodos huérfanos.
  const gestorEspejo = new GestorMundo();
  const espejo = crearNodoTest('raiz', null, 8, 8, true);
  espejo.gen = { nombre: 'remoto', version: 1, seed: 11, params: {} };
  gestorEspejo.mundo.set(espejo.id, espejo);
  gestorEspejo.activarNodo('raiz');
  gestorEspejo.registrarConector(conectorBase({
    id: 'portal-casa',
    nodoOrigenId: 'raiz',
    nodoDestinoId: 'casa-1',
    filaO: 1,
    columnaO: 1,
    filaD: 1,
    columnaD: 2,
    lado: null,
  }));
  const casaPropia = crearNodoTest('casa-1', 'raiz', 4, 3, true);
  casaPropia.tipo = 'personal';
  casaPropia.ownerId = 'L1';

  const tamanoAntes = gestorEspejo.mundo.size;
  assertLanza(
    () => gestorEspejo.atravesar('portal-casa'),
    'cruzar sin nodo provisto no inventa la casa con el generador remoto',
  );
  assert(gestorEspejo.mundo.size === tamanoAntes, 'el fallo del generador no deja nodos huérfanos');
  const cruceCasa = gestorEspejo.atravesar('portal-casa', casaPropia);
  assert(cruceCasa.nodo === casaPropia, 'atravesar usa el nodo provisto por el llamador');
  assert(gestorEspejo.nodoActivoId === 'casa-1', 'el nodo provisto queda como activo');
  assert(gestorEspejo.mundo.get('casa-1') === casaPropia, 'el nodo provisto se registra sin regenerarlo');

  const gestorPendiente = new GestorMundo();
  const conectorPendiente = conectorBase({ id: 'con-pendiente', nodoOrigenId: 'sin-nodo', nodoDestinoId: 'casa-x', lado: null });
  gestorPendiente.registrarConector(conectorPendiente);
  assert(
    gestorPendiente.conectores.get('con-pendiente') === conectorPendiente,
    'un conector sin origen se conserva hasta que llegue el nodo (sin ruido en consola)',
  );

  console.log(`${ok}/${total} ok`);
}
main();
