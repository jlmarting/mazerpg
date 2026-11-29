import { Celda } from './Celda';
import { GestorMundo } from './GestorMundo';
import { generarNodo, dimensionesPlanta, huellaCasaEspejo } from './generadores';
import {
  aplicarDeltaConPersistencia,
  arrancarMundoGestor,
  celdasCompatibilidad,
  esLadoAutoritativo,
  materializarNodo,
  planificarArranque,
  rehidratarNodoTrasCruce,
  sembrarCadenaZonas,
  sembrarCasaJugador,
  sembrarMundoBase,
  sembrarParcelaJugador,
  type NodoPersistidoLike,
  type PersistenciaMundoLike,
} from './integracion';
import { HousingLocal, puedeEditarNodo, type AlmacenamientoLocal } from './housing';
import {
  aplicarDelta,
  FMT_DELTA,
  leerSnapshotNodo,
  restaurarEnemigos,
  type DeltaMundo,
  type EnemigoFoto,
  type GenSpec,
  type NodoMundo,
} from './mundo';

declare const process: { exit(codigo: number): void };

class AlmacenTest implements AlmacenamientoLocal {
  private readonly datos: Map<string, string> = new Map();
  getItem(clave: string): string | null {
    return this.datos.has(clave) ? (this.datos.get(clave) as string) : null;
  }
  setItem(clave: string, valor: string): void {
    this.datos.set(clave, valor);
  }
  removeItem(clave: string): void {
    this.datos.delete(clave);
  }
  key(indice: number): string | null {
    return Array.from(this.datos.keys())[indice] ?? null;
  }
  get length(): number {
    return this.datos.size;
  }
}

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

class PersistenciaMock implements PersistenciaMundoLike {
  nodos: string[] = [];
  porNodo: Map<string, NodoPersistidoLike> = new Map();
  guardados: string[] = [];

  async listarNodos(): Promise<string[]> {
    return this.nodos;
  }

  async cargarNodo(nodoId: string): Promise<NodoPersistidoLike | null> {
    return this.porNodo.get(nodoId) ?? null;
  }

  async guardarNodo(nodoId: string, _gen: GenSpec, _ownerId: string | null): Promise<void> {
    this.guardados.push(nodoId);
  }
}

const GEN_RAIZ: GenSpec = { nombre: 'mazmorra', version: 1, seed: 42, params: {} };

function deltaAlimento(fila: number, columna: number): DeltaMundo {
  return {
    fmt: FMT_DELTA,
    nodoId: 'raiz',
    fila,
    columna,
    autoria: 'jugador-1',
    tick: 1,
    cambio: { tipo: 'objeto', campo: 'alimento', valor: { tipo: 'Manzana', pc: 5 } },
  };
}

function crearNodoPersonal(id: string, ownerId: string | null, filas: number, columnas: number): NodoMundo {
  const celdas: Celda[][] = [];
  for (let f = 0; f < filas; f++) {
    celdas[f] = [];
    for (let c = 0; c < columnas; c++) {
      celdas[f][c] = new Celda(f, c);
    }
  }
  return {
    id,
    padreId: null,
    transform: { df: 0, dc: 0 },
    filas,
    columnas,
    tipo: 'personal',
    gen: { nombre: 'mazmorra', version: 1, seed: 1, params: {} },
    celdas,
    ownerId,
  };
}

function mundoEsperado(gen: GenSpec, filas: number, columnas: number, deltas: DeltaMundo[]): Celda[][] {
  const celdas = generarNodo(gen, filas, columnas);
  for (const delta of deltas) aplicarDelta(celdas, delta);
  return celdas;
}

function mismosMundos(a: Celda[][], b: Celda[][]): boolean {
  if (a.length !== b.length) return false;
  for (let f = 0; f < a.length; f++) {
    if (a[f].length !== b[f].length) return false;
    for (let c = 0; c < a[f].length; c++) {
      const x = a[f][c];
      const y = b[f][c];
      if (x.esTransitable !== y.esTransitable) return false;
      if (JSON.stringify(x.alimento) !== JSON.stringify(y.alimento)) return false;
      if (JSON.stringify(x.burbuja) !== JSON.stringify(y.burbuja)) return false;
      if (x.tipoEscenario !== y.tipoEscenario || x.estadoEscenario !== y.estadoEscenario) return false;
      if (x.sueloDecor !== y.sueloDecor || x.mueble !== y.mueble) return false;
      if (x.tienePico !== y.tienePico) return false;
    }
  }
  return true;
}

function alcanzable(
  celdas: Celda[][],
  desde: { fila: number; columna: number },
  hasta: { fila: number; columna: number },
): boolean {
  const clave = (f: number, c: number): string => `${f},${c}`;
  const vistos = new Set<string>([clave(desde.fila, desde.columna)]);
  const cola: Array<{ fila: number; columna: number }> = [desde];
  while (cola.length > 0) {
    const p = cola.shift()!;
    if (p.fila === hasta.fila && p.columna === hasta.columna) return true;
    const celda = celdas[p.fila]?.[p.columna];
    if (!celda?.esTransitable) continue;
    const pasos = [
      { df: -1, dc: 0, muro: 'superior' as const, opuesto: 'inferior' as const },
      { df: 1, dc: 0, muro: 'inferior' as const, opuesto: 'superior' as const },
      { df: 0, dc: -1, muro: 'izquierdo' as const, opuesto: 'derecho' as const },
      { df: 0, dc: 1, muro: 'derecho' as const, opuesto: 'izquierdo' as const },
    ];
    for (const paso of pasos) {
      if (celda.muros[paso.muro]) continue;
      const nf = p.fila + paso.df;
      const nc = p.columna + paso.dc;
      const vecino = celdas[nf]?.[nc];
      if (!vecino?.esTransitable || vecino.muros[paso.opuesto]) continue;
      const k = clave(nf, nc);
      if (vistos.has(k)) continue;
      vistos.add(k);
      cola.push({ fila: nf, columna: nc });
    }
  }
  return false;
}

async function main(): Promise<void> {
  // Gate autoritativo por modo activo (regresion: invitado HTTP no siembra)
  assert(
    esLadoAutoritativo({ modo: 'firebase', esHost: false, firebaseMpActivo: false, httpMpActivo: false }) === true,
    'solo (sin multiplayer activo) es lado autoritativo',
  );
  assert(
    esLadoAutoritativo({ modo: 'manual', esHost: false, firebaseMpActivo: false, httpMpActivo: false }) === true,
    'manual es lado autoritativo',
  );
  assert(
    esLadoAutoritativo({ modo: 'firebase', esHost: true, firebaseMpActivo: true, httpMpActivo: false }) === true,
    'host firebase es lado autoritativo',
  );
  assert(
    esLadoAutoritativo({ modo: 'firebase', esHost: false, firebaseMpActivo: true, httpMpActivo: false }) === false,
    'invitado firebase no es lado autoritativo',
  );
  assert(
    esLadoAutoritativo({ modo: 'http', esHost: true, firebaseMpActivo: false, httpMpActivo: true }) === true,
    'host http es lado autoritativo',
  );
  assert(
    esLadoAutoritativo({ modo: 'http', esHost: false, firebaseMpActivo: false, httpMpActivo: true }) === false,
    'invitado http no es lado autoritativo (no siembra mundo local)',
  );

  // Decisión pura de arranque
  assert(planificarArranque([]).tipo === 'crear', 'sin nodos persistidos se decide crear la raíz');
  const conRaiz = planificarArranque(['raiz']);
  assert(conRaiz.tipo === 'cargar' && conRaiz.nodoId === 'raiz', 'con mundo persistido se carga la raíz');
  const conVarios = planificarArranque(['otro', 'raiz']);
  assert(
    conVarios.tipo === 'cargar' && conVarios.nodoId === 'raiz',
    'con varios nodos persistidos la raíz tiene prioridad',
  );
  const soloOtro = planificarArranque(['otro']);
  assert(
    soloOtro.tipo === 'cargar' && soloOtro.nodoId === 'otro',
    'sin raíz explícita se carga el primer nodo persistido',
  );

  // Partida sin mundos: un único nodo BSP, comportamiento actual
  const gestorNuevo = new GestorMundo();
  const { nodo: raizSinMundos, cargado: cargadoSinMundos } = await arrancarMundoGestor({
    gestor: gestorNuevo,
    persistencia: null,
    filas: 10,
    columnas: 8,
    genPorDefecto: GEN_RAIZ,
  });
  assert(raizSinMundos.id === 'raiz', 'sin mundos la raíz creada tiene id raiz');
  assert(cargadoSinMundos === false, 'un mundo recién creado se marca como no cargado');
  assert(raizSinMundos.padreId === null, 'sin mundos la raíz no tiene padre');
  assert(raizSinMundos.tipo === 'mazmorra', 'sin mundos la raíz es tipo mazmorra');
  assert(
    gestorNuevo.obtenerCeldas().length === 10 && gestorNuevo.obtenerCeldas()[0].length === 8,
    'sin mundos la raíz tiene las dimensiones pedidas',
  );
  assert(gestorNuevo.nodoActivoId === 'raiz', 'sin mundos la raíz queda como nodo activo');

  // Partida sin mundos con persistencia: materializa el nodo raíz
  const persistenciaVacia = new PersistenciaMock();
  const gestorPersistNuevo = new GestorMundo();
  await arrancarMundoGestor({
    gestor: gestorPersistNuevo,
    persistencia: persistenciaVacia,
    filas: 10,
    columnas: 10,
    genPorDefecto: GEN_RAIZ,
  });
  assert(
    persistenciaVacia.guardados.join(',') === 'raiz',
    'sin mundos el arranque materializa el nodo raíz (persistencia invocada)',
  );

  // Partida con mundos: carga el nodo persistido y lo deja activo
  const persistenciaLlena = new PersistenciaMock();
  persistenciaLlena.nodos = ['raiz'];
  persistenciaLlena.porNodo.set('raiz', {
    gen: GEN_RAIZ,
    ownerId: null,
    deltas: [deltaAlimento(0, 0)],
  });
  const gestorPersist = new GestorMundo();
  const arranqueCargado = await arrancarMundoGestor({
    gestor: gestorPersist,
    persistencia: persistenciaLlena,
    filas: 10,
    columnas: 10,
    genPorDefecto: { nombre: 'mazmorra', version: 1, seed: 999, params: {} },
  });
  assert(arranqueCargado.cargado === true, 'un mundo persistido se marca como cargado');
  assert(gestorPersist.nodoActivoId === 'raiz', 'con mundos el nodo persistido queda activo');
  const celdaCargada = gestorPersist.obtenerCeldas()[0][0];
  assert(
    celdaCargada.alimento !== null && celdaCargada.alimento.tipo === 'Manzana',
    'con mundos se aplican los deltas persistidos al materializar',
  );
  assert(
    persistenciaLlena.guardados.length === 0,
    'cargar un mundo persistido no re-materializa el nodo (no resetea metadatos)',
  );
  assert(
    JSON.stringify(gestorPersist.obtenerNodoActivo().gen) === JSON.stringify(GEN_RAIZ),
    'el nodo cargado conserva el gen persistido (no el gen por defecto)',
  );

  // Getter de compatibilidad: delega en el nodo activo
  const respaldo: Celda[][] = [];
  const compatConNodo = celdasCompatibilidad(gestorPersist, respaldo);
  assert(compatConNodo === gestorPersist.obtenerCeldas(), 'el getter de compatibilidad == nodo activo');
  assert(
    celdasCompatibilidad(gestorPersist, respaldo) === gestorPersist.obtenerNodoActivo().celdas,
    'el getter de compatibilidad devuelve las celdas del nodo activo',
  );
  const gestorVacio = new GestorMundo();
  assert(
    celdasCompatibilidad(gestorVacio, respaldo) === respaldo,
    'sin nodo activo el getter de compatibilidad devuelve el respaldo (retrocompat)',
  );

  // Gate owner-only + persistencia (item T7-5/T7-3)
  const gestorCasa = new GestorMundo();
  const casa = crearNodoPersonal('casa-1', 'dueno', 5, 5);
  gestorCasa.mundo.set(casa.id, casa);
  gestorCasa.nodoActivoId = casa.id;
  const persistidos: DeltaMundo[] = [];
  const deltaDueno = deltaAlimento(0, 0);
  deltaDueno.nodoId = 'casa-1';
  deltaDueno.autoria = 'dueno';
  assert(
    aplicarDeltaConPersistencia(gestorCasa, [], deltaDueno, true, (d) => persistidos.push(d)) === true,
    'el dueño puede aplicar un delta sobre su nodo personal',
  );
  assert(persistidos.length === 1, 'un delta autorizado del host se persiste');

  const deltaIntruso = deltaAlimento(0, 0);
  deltaIntruso.nodoId = 'casa-1';
  deltaIntruso.autoria = 'intruso';
  assert(
    aplicarDeltaConPersistencia(gestorCasa, [], deltaIntruso, true, (d) => persistidos.push(d)) === false,
    'un no-owner no puede aplicar el delta sobre la casa',
  );
  assert(persistidos.length === 1, 'un delta rechazado por el gate no se persiste');

  const deltaNoHost = deltaAlimento(0, 0);
  deltaNoHost.nodoId = 'casa-1';
  deltaNoHost.autoria = 'dueno';
  assert(
    aplicarDeltaConPersistencia(gestorCasa, [], deltaNoHost, false, (d) => persistidos.push(d)) === true,
    'un cliente no-host aplica el delta localmente',
  );
  assert(persistidos.length === 1, 'un cliente no-host no persiste el delta');

  // Regresión Critical: conectorEn sin nodo activo no lanza (retrocompat)
  const gestorSinNodo = new GestorMundo();
  let lanzoConectorEn = false;
  let conectorVacio: unknown = 'sin-asignar';
  try {
    conectorVacio = gestorSinNodo.conectorEn(0, 0);
  } catch {
    lanzoConectorEn = true;
  }
  assert(!lanzoConectorEn, 'conectorEn sin nodo activo no lanza');
  assert(conectorVacio === null, 'conectorEn sin nodo activo devuelve null');

  // Fix round 1 / item 2: un nodo compactado (fase 2) se carga — gen + celdas plegadas + deltas pendientes
  const GEN_COMPACTADO: GenSpec = { nombre: 'mazmorra', version: 1, seed: 42, params: {} };
  const cavarPlegado: DeltaMundo = {
    fmt: FMT_DELTA,
    nodoId: 'raiz',
    fila: 0,
    columna: 0,
    autoria: 'L1',
    tick: 5,
    cambio: { tipo: 'cavar' },
  };
  const escenarioPlegado: DeltaMundo = {
    fmt: FMT_DELTA,
    nodoId: 'raiz',
    fila: 1,
    columna: 1,
    autoria: 'L1',
    tick: 6,
    cambio: { tipo: 'escenario', tipoEscenario: 'puerta', estado: 'cerrada' },
  };
  const alimentoPendiente: DeltaMundo = {
    fmt: FMT_DELTA,
    nodoId: 'raiz',
    fila: 2,
    columna: 2,
    autoria: 'L1',
    tick: 30,
    cambio: { tipo: 'objeto', campo: 'alimento', valor: { tipo: 'Manzana', pc: 5 } },
  };

  const persistenciaCompactada = new PersistenciaMock();
  persistenciaCompactada.nodos = ['raiz'];
  persistenciaCompactada.porNodo.set('raiz', {
    gen: GEN_COMPACTADO,
    ownerId: null,
    deltas: [alimentoPendiente],
    snapshot: { formato: 1, celdas: [cavarPlegado, escenarioPlegado] },
    ultimaCompactacionTick: 10,
  });
  const gestorCompactado = new GestorMundo();
  const arranqueCompactado = await arrancarMundoGestor({
    gestor: gestorCompactado,
    persistencia: persistenciaCompactada,
    filas: 10,
    columnas: 10,
    genPorDefecto: { nombre: 'mazmorra', version: 1, seed: 1, params: {} },
  });
  assert(
    arranqueCompactado.cargado === true,
    'cargar un nodo compactado (fase 2, snapshot formato 1) ya no se rechaza',
  );
  assert(
    gestorCompactado.nodoActivoId === 'raiz',
    'un nodo compactado cargado deja su nodo como activo',
  );
  const esperadoCompactado = mundoEsperado(GEN_COMPACTADO, 10, 10, [cavarPlegado, escenarioPlegado, alimentoPendiente]);
  assert(
    mismosMundos(gestorCompactado.obtenerCeldas(), esperadoCompactado),
    'la reconstrucción coincide con gen + todos los deltas en orden de tick (celdas plegadas + pendientes)',
  );
  const celdaComp = gestorCompactado.obtenerCeldas();
  assert(
    celdaComp[0][0].esTransitable === true &&
      celdaComp[1][1].tipoEscenario === 'puerta' &&
      celdaComp[1][1].estadoEscenario === 'cerrada' &&
      celdaComp[2][2].alimento !== null && celdaComp[2][2].alimento?.tipo === 'Manzana',
    'los delta plegados y el pendiente quedan aplicados a las celdas concretas',
  );

  // Un delta residual con tick <= ultimaCompactacionTick ya está plegado: no se re-aplica en la carga
  const picoRetrasado: DeltaMundo = {
    fmt: FMT_DELTA,
    nodoId: 'raiz',
    fila: 0,
    columna: 0,
    autoria: 'L1',
    tick: 8,
    cambio: { tipo: 'objeto', campo: 'tienePico', valor: true },
  };
  const persistenciaResidual = new PersistenciaMock();
  persistenciaResidual.nodos = ['raiz'];
  persistenciaResidual.porNodo.set('raiz', {
    gen: GEN_COMPACTADO,
    ownerId: null,
    deltas: [picoRetrasado, alimentoPendiente],
    snapshot: { formato: 1, celdas: [cavarPlegado, escenarioPlegado] },
    ultimaCompactacionTick: 10,
  });
  const gestorResidual = new GestorMundo();
  await arrancarMundoGestor({
    gestor: gestorResidual,
    persistencia: persistenciaResidual,
    filas: 10,
    columnas: 10,
    genPorDefecto: GEN_COMPACTADO,
  });
  assert(
    gestorResidual.obtenerCeldas()[0][0].tienePico === false,
    'un delta residual con tick <= ultimaCompactacionTick no se re-aplica (ya está plegado)',
  );

  // Snapshot corrupto/sin formato: degradar a fase 1 (gen + TODOS los deltas)
  const cavarCorrupto: DeltaMundo = {
    fmt: FMT_DELTA,
    nodoId: 'raiz',
    fila: 3,
    columna: 3,
    autoria: 'L1',
    tick: 5,
    cambio: { tipo: 'cavar' },
  };
  const picoCorrupto: DeltaMundo = {
    fmt: FMT_DELTA,
    nodoId: 'raiz',
    fila: 4,
    columna: 4,
    autoria: 'L1',
    tick: 12,
    cambio: { tipo: 'objeto', campo: 'tienePico', valor: true },
  };
  const persistenciaCorrupta = new PersistenciaMock();
  persistenciaCorrupta.nodos = ['raiz'];
  persistenciaCorrupta.porNodo.set('raiz', {
    gen: GEN_COMPACTADO,
    ownerId: null,
    deltas: [cavarCorrupto, picoCorrupto],
    snapshot: { formato: 2, celdas: [cavarPlegado] },
    ultimaCompactacionTick: 10,
  });
  const gestorCorrupto = new GestorMundo();
  const arranqueCorrupto = await arrancarMundoGestor({
    gestor: gestorCorrupto,
    persistencia: persistenciaCorrupta,
    filas: 10,
    columnas: 10,
    genPorDefecto: GEN_COMPACTADO,
  });
  assert(
    arranqueCorrupto.cargado === true &&
      gestorCorrupto.obtenerCeldas()[3][3].esTransitable === true &&
      gestorCorrupto.obtenerCeldas()[4][4].tienePico === true,
    'snapshot sin formato 1: se degrada a gen + todos los deltas (como fase 1, sin throw)',
  );
  const esperadoCorrupto = mundoEsperado(GEN_COMPACTADO, 10, 10, [cavarCorrupto, picoCorrupto]);
  assert(
    mismosMundos(gestorCorrupto.obtenerCeldas(), esperadoCorrupto),
    'la degradación reproduce gen + todos los deltas en orden de tick',
  );

  // C1: sembrado mínimo de mundo (conector alcanzable + portal de housing)
  const almacenCasa = new AlmacenTest();
  const housing = new HousingLocal('L1', almacenCasa);
  const gestorSembrado = new GestorMundo();
  const raizSembrada = gestorSembrado.crearMundoInicial(GEN_RAIZ, 20, 20);
  const sembrado = sembrarMundoBase({
    gestor: gestorSembrado,
    housing,
    idLocal: 'L1',
    filas: 20,
    columnas: 20,
  });
  assert(sembrado !== null, 'sembrarMundoBase produce el sembrado mínimo');
  if (sembrado) {
    assert(
      gestorSembrado.conectores.size >= 2,
      'sembrarMundoBase registra el conector de zona y el portal de housing',
    );
    assert(
      sembrado.conectorInter.nodoOrigenId === raizSembrada.id,
      'el conector de zona parte del nodo raíz',
    );
    assert(
      sembrado.conectorInter.nodoDestinoId === sembrado.nodoHijo.id &&
        sembrado.nodoHijo.tipo === 'abierto',
      'el conector de zona apunta a un nodo hijo generado con otro generador (abierto)',
    );
    assert(
      raizSembrada.celdas[sembrado.conectorInter.filaO][sembrado.conectorInter.columnaO].esTransitable,
      'el origen del conector de zona es una celda transitable',
    );
    assert(
      sembrado.nodoHijo.celdas[sembrado.conectorInter.filaD][sembrado.conectorInter.columnaD].esTransitable,
      'el destino del conector de zona es una celda transitable',
    );
    assert(
      gestorSembrado.conectorEn(sembrado.conectorInter.filaO, sembrado.conectorInter.columnaO) ===
        sembrado.conectorInter,
      'conectorEn localiza el conector de zona desde su celda',
    );
    assert(
      sembrado.conectorInter.lado === 'este' && sembrado.conectorInterVuelta.lado === 'oeste',
      'los conectores de zona son costuras continuas este/oeste',
    );
    assert(
      sembrado.nodoHijo.transform.df === 0 && sembrado.nodoHijo.transform.dc === 20,
      'el hijo se coloca al este de la raíz (transform derivado, dc=columnas)',
    );
    assert(
      JSON.stringify(gestorSembrado.transformAbsoluto(sembrado.nodoHijo.id)) ===
        JSON.stringify({ df: 0, dc: 20 }),
      'transformAbsoluto del hijo coincide con su colocación espacial',
    );
    assert(
      raizSembrada.celdas[sembrado.conectorInter.filaO][sembrado.conectorInter.columnaO].esTransitable &&
        raizSembrada.celdas[sembrado.conectorInter.filaO][sembrado.conectorInter.columnaO].muros.derecho === false,
      'la celda de salida este de la raíz queda transitable y con el muro derecho abierto',
    );
    assert(
      sembrado.nodoHijo.celdas[sembrado.conectorInter.filaD][sembrado.conectorInter.columnaD].esTransitable &&
        sembrado.nodoHijo.celdas[sembrado.conectorInter.filaD][sembrado.conectorInter.columnaD].muros.izquierdo === false,
      'la celda de llegada oeste del hijo queda transitable y con el muro izquierdo abierto',
    );
    assert(
      sembrado.portalHousing.lado === null && sembrado.portalHousingVuelta.lado === null,
      'el portal de housing sigue siendo teletransporte (lado null)',
    );
    const inicioRaiz = raizSembrada.celdas.flat().find((c) => c.esTransitable);
    const inicioHijo = sembrado.nodoHijo.celdas.flat().find((c) => c.esTransitable);
    assert(
      !!inicioRaiz &&
        alcanzable(
          raizSembrada.celdas,
          { fila: inicioRaiz.fila, columna: inicioRaiz.columna },
          { fila: sembrado.conectorInter.filaO, columna: sembrado.conectorInter.columnaO },
        ),
      'la celda de la costura este es alcanzable caminando desde el interior de la raíz',
    );
    assert(
      !!inicioHijo &&
        alcanzable(
          sembrado.nodoHijo.celdas,
          { fila: inicioHijo.fila, columna: inicioHijo.columna },
          { fila: sembrado.conectorInter.filaD, columna: sembrado.conectorInter.columnaD },
        ),
      'la celda de llegada oeste es alcanzable caminando desde el interior del hijo',
    );

    assert(
      gestorSembrado.conectorEn(sembrado.portalHousing.filaO, sembrado.portalHousing.columnaO) ===
        sembrado.portalHousing,
      'conectorEn localiza el portal de housing desde su celda',
    );
    assert(
      sembrado.casa.ownerId === 'L1' && sembrado.portalHousing.housingOwnerId === 'L1',
      'el portal de housing pertenece al jugador local',
    );
    assert(
      sembrado.portalHousing.nodoDestinoId === sembrado.casa.id,
      'el portal de housing apunta a la casa del dueño',
    );
    assert(
      raizSembrada.celdas[sembrado.portalHousing.filaO][sembrado.portalHousing.columnaO].esTransitable,
      'el origen del portal de housing es una celda transitable',
    );
    assert(
      housing.portales().some((c) => c.id === sembrado.portalHousing.id),
      'el portal de housing queda registrado en HousingLocal (fuente de atenuación)',
    );
    assert(
      housing.portalDisponible(sembrado.portalHousing, new Set(['L1'])) === true,
      'el portal de housing está activo con el dueño online',
    );
    assert(
      housing.portalDisponible(sembrado.portalHousing, new Set<string>()) === false,
      'el portal de housing queda inactivo con el dueño offline',
    );
    assert(
      housing.cargarCasa()?.ownerId === 'L1',
      'la casa sembrada queda persistida localmente para el dueño',
    );

    const aparicionSembrado = gestorSembrado.atravesar(sembrado.conectorInter.id);
    assert(
      aparicionSembrado.nodo.id === sembrado.nodoHijo.id &&
        gestorSembrado.nodoActivoId === sembrado.nodoHijo.id,
      'la travesía del conector de zona conmuta el nodo activo al hijo (alcanzable en runtime)',
    );

    // --- M3: conectores espejo (vuelta) ---
    assert(
      sembrado.conectorInterVuelta.id !== sembrado.conectorInter.id &&
        sembrado.conectorInterVuelta.tipo === 'entrada' &&
        sembrado.conectorInterVuelta.nodoOrigenId === sembrado.nodoHijo.id &&
        sembrado.conectorInterVuelta.nodoDestinoId === raizSembrada.id,
      'el conector de zona registra un espejo de vuelta (hijo -> raíz)',
    );
    assert(
      gestorSembrado.conectorEn(sembrado.conectorInter.filaD, sembrado.conectorInter.columnaD) ===
        sembrado.conectorInterVuelta,
      'conectorEn localiza el espejo en la celda de llegada del hijo',
    );
    assert(
      sembrado.portalHousingVuelta.tipo === 'entrada' &&
        sembrado.portalHousingVuelta.nodoOrigenId === sembrado.casa.id &&
        sembrado.portalHousingVuelta.nodoDestinoId === raizSembrada.id,
      'el portal de housing registra un espejo de vuelta (casa -> raíz)',
    );
    assert(
      sembrado.casa.celdas[sembrado.portalHousingVuelta.filaO][sembrado.portalHousingVuelta.columnaO].esPortal,
      'el espejo de vuelta marca esPortal en la celda de llegada de la casa',
    );

    // ida y vuelta reales por el conector de zona
    const gestorIda = new GestorMundo();
    const raizIda = gestorIda.crearMundoInicial(GEN_RAIZ, 20, 20);
    const sembradoIda = sembrarMundoBase({
      gestor: gestorIda,
      housing: new HousingLocal('L1', new AlmacenTest()),
      idLocal: 'L1',
      filas: 20,
      columnas: 20,
    });
    assert(sembradoIda !== null, 'el sembrado de ida/vuelta se produce');
    if (sembradoIda) {
      gestorIda.atravesar(sembradoIda.conectorInter.id);
      assert(
        gestorIda.nodoActivoId === sembradoIda.nodoHijo.id,
        'ida: el nodo activo es el hijo generado',
      );
      const vuelta = gestorIda.atravesar(sembradoIda.conectorInterVuelta.id);
      assert(gestorIda.nodoActivoId === raizIda.id, 'vuelta: el nodo activo regresa a la raíz');
      assert(
        vuelta.fila === sembradoIda.conectorInter.filaO &&
          vuelta.columna === sembradoIda.conectorInter.columnaO,
        'vuelta: se aterriza en la celda del conector de zona en la raíz',
      );

      gestorIda.atravesar(sembradoIda.portalHousing.id);
      assert(gestorIda.nodoActivoId === sembradoIda.casa.id, 'ida: el nodo activo es la casa');
      const casaVuelta = gestorIda.atravesar(sembradoIda.portalHousingVuelta.id);
      assert(gestorIda.nodoActivoId === raizIda.id, 'vuelta: desde la casa se regresa a la raíz');
      assert(
        casaVuelta.fila === sembradoIda.portalHousing.filaO &&
          casaVuelta.columna === sembradoIda.portalHousing.columnaO,
        'vuelta: se aterriza en la celda del portal de housing en la raíz',
      );
    }
  }

  // --- A4: casa por jugador (el host siembra N casas y portales) ---
  if (sembrado) {
    const casaB = sembrarCasaJugador({ gestor: gestorSembrado, housing, ownerId: 'L2' });
    assert(casaB !== null, 'sembrarCasaJugador produce la casa del invitado');
    if (casaB) {
      assert(
        casaB.casa.id === 'casa-L2' && casaB.casa.ownerId === 'L2',
        'la casa del invitado es personal y de su dueño',
      );
      assert(
        casaB.portal.housingOwnerId === 'L2' && casaB.portal.nodoDestinoId === casaB.casa.id,
        'el portal del invitado apunta a su casa',
      );
      assert(
        casaB.portal.filaO !== sembrado.portalHousing.filaO ||
          casaB.portal.columnaO !== sembrado.portalHousing.columnaO,
        'los portales de dos jugadores ocupan celdas distintas',
      );
      assert(
        puedeEditarNodo(casaB.casa, 'L2') && !puedeEditarNodo(casaB.casa, 'L1'),
        'solo el dueño edita su casa; el otro jugador solo visita',
      );
      const conectoresAntes = gestorSembrado.conectores.size;
      const casaB2 = sembrarCasaJugador({ gestor: gestorSembrado, housing, ownerId: 'L2' });
      assert(
        casaB2 !== null && casaB2.casa.id === casaB.casa.id && casaB2.portal.id === casaB.portal.id,
        'sembrarCasaJugador es idempotente',
      );
      assert(
        gestorSembrado.conectores.size === conectoresAntes,
        'la segunda siembra no duplica conectores',
      );
    }
  }

  // --- A4: la casa persistida del invitado se restaura sin duplicar ni cambiar el nodo activo ---
  {
    const gestorA = new GestorMundo();
    gestorA.crearMundoInicial(GEN_RAIZ, 20, 20);
    const housingA = new HousingLocal('L1', new AlmacenTest());
    const creada = sembrarCasaJugador({ gestor: gestorA, housing: housingA, ownerId: 'L2' });
    assert(creada !== null, 'A4: casa del invitado creada para persistir');
    if (creada) {
      const delta: DeltaMundo = {
        fmt: FMT_DELTA,
        nodoId: creada.casa.id,
        fila: 0,
        columna: 0,
        autoria: 'L2',
        tick: 5,
        cambio: { tipo: 'decor', campo: 'mueble', valor: 'mesa' },
      };
      const fake = new PersistenciaMock();
      fake.nodos = [creada.casa.id];
      fake.porNodo.set(creada.casa.id, {
        gen: creada.casa.gen,
        ownerId: 'L2',
        deltas: [delta],
        snapshot: null,
        ultimaCompactacionTick: 0,
      });
      const gestorB = new GestorMundo();
      gestorB.crearMundoInicial(GEN_RAIZ, 20, 20);
      const persistido = fake.porNodo.get(creada.casa.id)!;
      const dims = dimensionesPlanta(persistido.gen.params);
      materializarNodo(gestorB, creada.casa.id, persistido, dims.filas, dims.columnas, false);
      assert(
        gestorB.nodoActivoId === 'raiz',
        'A4: materializar la casa persistida no cambia el nodo activo',
      );
      const housingB = new HousingLocal('L1', new AlmacenTest());
      const restaurada = sembrarCasaJugador({ gestor: gestorB, housing: housingB, ownerId: 'L2' });
      assert(
        restaurada !== null && restaurada.casa.id === creada.casa.id && restaurada.casa.ownerId === 'L2',
        'A4: la casa persistida se reutiliza (no se duplica)',
      );
      assert(
        gestorB.mundo.get(creada.casa.id)?.celdas[0][0].mueble === 'mesa',
        'A4: la historia persistida de la casa se aplica al restaurar',
      );
    }
  }

  // --- M1: casaPrevia se adopta tal cual (no se regenera) ---
  const gestorPrevio = new GestorMundo();
  gestorPrevio.crearMundoInicial(GEN_RAIZ, 20, 20);
  const casaPrevia = crearNodoPersonal('casa-prev', 'L1', 5, 5);
  casaPrevia.celdas[0][0].tipoEscenario = 'puerta';
  const sembradoPrevio = sembrarMundoBase({
    gestor: gestorPrevio,
    housing: new HousingLocal('L1', new AlmacenTest()),
    idLocal: 'L1',
    filas: 20,
    columnas: 20,
    casaPrevia,
  });
  assert(sembradoPrevio !== null, 'sembrarMundoBase acepta casaPrevia y produce sembrado');
  if (sembradoPrevio) {
    assert(
      gestorPrevio.mundo.get('casa-prev') === casaPrevia,
      'casaPrevia queda registrada en el gestor (no se regenera)',
    );
    assert(sembradoPrevio.casa.id === 'casa-prev', 'el sembrado usa la casa previa como casa');
    assert(
      sembradoPrevio.portalHousing.nodoDestinoId === 'casa-prev',
      'el portal de housing apunta a la casa previa',
    );
    assert(
      gestorPrevio.mundo.get('casa-L1') === undefined,
      'no se genera la casa nueva cuando hay casaPrevia',
    );
  }

  // --- Fase 2: restauración fiel de enemigos desde el snapshot del nodo ---
  const fotoRestaurar: EnemigoFoto[] = [
    { id: '3', fila: 2, columna: 3, nombre: 'Orco de la sala', tipo: 'Orco', vidaActual: 4, vidaMaxima: 10 },
    { id: '8', fila: 7, columna: 8, nombre: 'Esqueleto', tipo: 'Esqueleto', vidaActual: 0, vidaMaxima: 8 },
    { id: '5', fila: 9, columna: 1, nombre: 'Goblin', tipo: 'Goblin', vidaActual: 3, vidaMaxima: 6 },
  ];
  const reconstruidos = restaurarEnemigos(
    { formato: 1, enemigos: fotoRestaurar },
    (d) => ({ ...d, estaVivo: d.vidaActual > 0 }),
  );
  assert(reconstruidos.length === 3, 'restaurarEnemigos reconstruye la foto completa');
  assert(
    reconstruidos[0].id === '3' &&
      reconstruidos[0].fila === 2 &&
      reconstruidos[0].columna === 3 &&
      reconstruidos[0].nombre === 'Orco de la sala' &&
      reconstruidos[0].tipo === 'Orco' &&
      reconstruidos[0].vidaActual === 4 &&
      reconstruidos[0].vidaMaxima === 10,
    'restauración fiel: id/posición/nombre/tipo/vida quedan tal cual la foto',
  );
  assert(
    reconstruidos[1].fila === 7 && reconstruidos[1].columna === 8,
    'las posiciones se restauran tal cual (también para muertos)',
  );
  assert(
    reconstruidos[1].estaVivo === false && reconstruidos[1].vidaActual === 0,
    'los muertos siguen muertos al restaurar (vidaActual 0 -> estaVivo false)',
  );
  assert(
    reconstruidos[0].estaVivo === true && reconstruidos[2].estaVivo === true,
    'los vivos siguen vivos al restaurar',
  );

  assert(restaurarEnemigos(undefined, (d) => d).length === 0, 'sin snapshot no hay restauración');
  assert(restaurarEnemigos(null, (d) => d).length === 0, 'snapshot null: restauración vacía');
  assert(
    restaurarEnemigos({ formato: 1 }, (d) => d).length === 0,
    'snapshot sin enemigos: restauración vacía (el llamador deja la siembra)',
  );
  assert(
    restaurarEnemigos(
      { formato: 2, enemigos: [{ id: 'x', fila: 0, columna: 0, nombre: '?', tipo: '?', vidaActual: 1, vidaMaxima: 2 }] },
      (d) => d,
    ).length === 0,
    'formato desconocido se ignora (forward-compat)',
  );

  const conInvalidez = {
    formato: 1,
    enemigos: [
      { id: 'a', fila: 1, columna: 1, nombre: 'n', tipo: 'Orco', vidaActual: '5', vidaMaxima: 10 },
      { id: 'b', fila: 2, columna: 2, nombre: 'n', tipo: 'Orco', vidaActual: 5, vidaMaxima: 10 },
      { id: 'c', fila: -3, columna: 2, nombre: 'n', tipo: 'Orco', vidaActual: 5, vidaMaxima: 10 },
    ],
  };
  assert(
    restaurarEnemigos(conInvalidez, (d) => d).length === 1 &&
      restaurarEnemigos(conInvalidez, (d) => d)[0].id === 'b',
    'las entradas de foto corruptas se descartan (tolerancia a datos remotos)',
  );

  const clampeada = restaurarEnemigos(
    { formato: 1, enemigos: [{ id: 'c', fila: 0, columna: 0, nombre: 'n', tipo: 't', vidaActual: 99, vidaMaxima: 10 }] },
    (d) => d,
  );
  assert(
    clampeada.length === 1 && clampeada[0].vidaActual === 10,
    'la vida restaurada se acota a [0, vidaMaxima]',
  );

  // --- M3: la foto de enemigos se acota a las dims del destino ---
  const fotoGrande: EnemigoFoto[] = [
    { id: 'g1', fila: 30, columna: 24, nombre: 'Minotauro', tipo: 'Minotauro', vidaActual: 5, vidaMaxima: 10 },
    { id: 'g2', fila: 5, columna: 8, nombre: 'Goblin', tipo: 'Goblin', vidaActual: 0, vidaMaxima: 8 },
    { id: 'g3', fila: 8, columna: 15, nombre: 'Orco', tipo: 'Orco', vidaActual: 3, vidaMaxima: 10 },
    { id: 'g4', fila: 0, columna: 16, nombre: 'Orco borde', tipo: 'Orco', vidaActual: 2, vidaMaxima: 10 },
  ];
  const acotada = restaurarEnemigos({ formato: 1, enemigos: fotoGrande }, (d) => ({ ...d, estaVivo: d.vidaActual > 0 }), { filas: 9, columnas: 16 });
  const idsAcotados = acotada.map((e) => e.id).join(',');
  assert(
    acotada.length === 2 && idsAcotados === 'g2,g3',
    'M3 dims: fila 30 sobre rejilla 9×16 se descarta (sin posiciones inventadas) y columna 16 = columnas también',
  );
  assert(
    acotada.some((e) => e.id === 'g2' && e.estaVivo === false && e.vidaActual === 0),
    'M3 dims: los muertos VÁLIDOS se conservan (siguen muertos)',
  );
  assert(
    acotada.some((e) => e.id === 'g3' && e.fila === 8 && e.columna === 15 && e.estaVivo === true),
    'M3 dims: la foto válida se conserva tal cual en el borde de rejilla (8,15)',
  );
  assert(
    restaurarEnemigos({ formato: 1, enemigos: fotoGrande }, (d) => ({ ...d, estaVivo: d.vidaActual > 0 })).length === 4,
    'M3: sin dims no hay filtro (compatibilidad con el llamador sin nodo activo)',
  );

  const leido = leerSnapshotNodo({
    formato: 1,
    escenario: [{ fila: 0, columna: 0, tipoEscenario: 'puerta', estadoEscenario: 'cerrada' }],
    celdas: [deltaAlimento(0, 0)],
  });
  assert(
    leido.formato === 1 &&
      leido.escenario?.length === 1 &&
      leido.escenario[0].tipoEscenario === 'puerta' &&
      leido.celdas?.length === 1 &&
      leido.celdas[0].tick === 1,
    'leerSnapshotNodo conserva las partes reconocidas del formato 1 (escenario/celdas)',
  );
  assert(
    leerSnapshotNodo({ formato: 3, enemigos: fotoRestaurar }).enemigos === undefined,
    'leerSnapshotNodo rechaza formato distinto de 1',
  );
  assert(
    leerSnapshotNodo('basura').formato === 1 && !leerSnapshotNodo('basura').enemigos,
    'leerSnapshotNodo tolera datos no-objeto (snapshot vacío normalizado)',
  );

  // --- Fase 2 (I1): historia del nodo destino rehidratada tras el cruce ---
  // El host con persistenciaMundo materializa el destino por gen al travesar
  // (atravesar -> materializarDestino); la historia persistida (snapshot.celdas
  // + deltas por tick) debe aplicarse sobre ese nodo ANTES de que el mapa viaje
  // al invitado (enviarMapaAlInvitado). El guard anti-race
  // (nodoActivoId !== destinoId) y la llamada quedan wiring en main.ts
  // (conmutarSnapshotEnemigos): solo-en-tsc, main no es bundle-eable.
  const gestorCruce = new GestorMundo();
  gestorCruce.crearMundoInicial(GEN_RAIZ, 6, 6);
  gestorCruce.registrarPortalPersonal({
    id: 'con-casa-1',
    tipo: 'portal',
    nodoOrigenId: 'raiz',
    filaO: 0,
    columnaO: 0,
    nodoDestinoId: 'casa-L1',
    filaD: 0,
    columnaD: 0,
    housingOwnerId: 'L1',
  });
  gestorCruce.atravesar('con-casa-1');
  assert(gestorCruce.nodoActivoId === 'casa-L1', 'I1: el cruce activa el nodo destino materializado por gen');
  const destinoI1 = gestorCruce.mundo.get('casa-L1');
  assert(
    destinoI1 !== undefined && destinoI1.celdas[1][1].mueble === null,
    'I1: sin historia el destino materializado por gen no lleva edición alguna (el gen mazmorra no coloca muebles)',
  );
  const casaPersistida: NodoPersistidoLike = {
    gen: GEN_RAIZ,
    ownerId: 'L1',
    deltas: [
      { fmt: FMT_DELTA, nodoId: 'casa-L1', fila: 1, columna: 1, autoria: 'L1', tick: 5, cambio: { tipo: 'cavar' } },
      {
        fmt: FMT_DELTA,
        nodoId: 'casa-L1',
        fila: 1,
        columna: 1,
        autoria: 'L1',
        tick: 7,
        cambio: { tipo: 'objeto', campo: 'alimento', valor: { tipo: 'Manzana', pc: 5 } },
      },
      { fmt: FMT_DELTA, nodoId: 'casa-L1', fila: 2, columna: 2, autoria: 'L1', tick: 9, cambio: { tipo: 'decor', campo: 'mueble', valor: 'mesa' } },
    ],
  };
  const aplicoI1 = rehidratarNodoTrasCruce(gestorCruce, 'casa-L1', casaPersistida);
  assert(aplicoI1 === true, 'I1: rehidratarNodoTrasCruce aplica la historia persistida del destino');
  assert(
    !!destinoI1 &&
      destinoI1.celdas[1][1].esTransitable === true &&
      destinoI1.celdas[1][1].alimento !== null &&
      destinoI1.celdas[1][1].alimento?.tipo === 'Manzana',
    'I1: tras el flujo de cruce la celda del destino queda transitable y con alimento (historia completa)',
  );
  assert(
    !!destinoI1 && destinoI1.celdas[2][2].mueble === 'mesa',
    'I1: el decor persistido del destino se rehidrata al travesar',
  );
  assert(
    !!destinoI1 && gestorCruce.obtenerCeldas() === destinoI1.celdas,
    'I1: las celdas del nodo activo del cruce son las rehidratadas (la vista y el envío las observan)',
  );

  assert(rehidratarNodoTrasCruce(gestorCruce, 'nodo-fantasma', casaPersistida) === false, 'I1: destino inexistente no rehidrata (guard de nodo)');
  assert(rehidratarNodoTrasCruce(gestorCruce, 'casa-L1', null) === false, 'I1: sin doc persistido no rehidrata (guard de doc)');
  assert(
    rehidratarNodoTrasCruce(gestorCruce, 'casa-L1', { gen: GEN_RAIZ, ownerId: null, deltas: [] }) === false,
    'I1: doc sin historia (sin deltas ni snapshot) no rehidrata',
  );


  // F4b: cadena determinista de zonas (20×20 para el test)
  const gestorCadena = new GestorMundo();
  gestorCadena.crearMundoInicial(GEN_RAIZ, 20, 20);
  const baseCadena = sembrarMundoBase({
    gestor: gestorCadena,
    housing: new HousingLocal('L1', new AlmacenTest()),
    idLocal: 'L1',
    filas: 20,
    columnas: 20,
  });
  assert(baseCadena !== null, 'la base de la cadena se siembra');
  if (baseCadena) {
    const creadas = sembrarCadenaZonas(gestorCadena, baseCadena.nodoHijo, 3, { filas: 20, columnas: 20 });
    assert(creadas.length === 3, 'sembrarCadenaZonas crea 3 zonas nuevas (2..4)');
    assert(
      creadas.map((n) => n.id).join(',') === 'zona-abierto-2,zona-abierto-3,zona-abierto-4',
      'las zonas nuevas tienen ids consecutivos',
    );
    const z2 = gestorCadena.mundo.get('zona-abierto-2')!;
    const z3 = gestorCadena.mundo.get('zona-abierto-3')!;
    const z4 = gestorCadena.mundo.get('zona-abierto-4')!;
    assert(
      gestorCadena.transformAbsoluto(z2.id).dc === 40 &&
        gestorCadena.transformAbsoluto(z3.id).dc === 60 &&
        gestorCadena.transformAbsoluto(z4.id).dc === 80,
      'la cadena coloca las zonas al este con dc creciente',
    );
    assert(
      gestorCadena.transformAbsoluto(z2.id).df === 0 &&
        gestorCadena.transformAbsoluto(z3.id).df === 0 &&
        gestorCadena.transformAbsoluto(z4.id).df === 0,
      'con las mismas dimensiones la cadena mantiene la fila',
    );
    assert(
      gestorCadena.mundo.size === 7,
      'la cadena deja root + zona1 + 3 zonas + casa + parcela en el gestor',
    );
    const ida2 = gestorCadena.conectores.get('conector-zona-abierto-2');
    gestorCadena.activarNodo('zona-abierto-1');
    assert(
      !!ida2 && ida2.lado === 'este' && gestorCadena.conectorEn(ida2.filaO, ida2.columnaO) === ida2,
      'el conector zona1→zona2 es una costura este registrada en su celda',
    );
    const vuelta2 = gestorCadena.conectores.get('conector-zona-abierto-2-vuelta');
    assert(
      !!vuelta2 && vuelta2.lado === 'oeste' && vuelta2.nodoDestinoId === 'zona-abierto-1',
      'la cadena crea el espejo oeste zona2→zona1',
    );
    const inicioZ2 = z2.celdas.flat().find((c) => c.esTransitable);
    assert(
      !!inicioZ2 &&
        !!ida2 &&
        alcanzable(
          z2.celdas,
          { fila: inicioZ2.fila, columna: inicioZ2.columna },
          { fila: ida2.filaD, columna: ida2.columnaD },
        ),
      'la llegada a zona2 es alcanzable desde su interior',
    );
    const conectoresAntes = gestorCadena.conectores.size;
    const creadas2 = sembrarCadenaZonas(gestorCadena, baseCadena.nodoHijo, 3, { filas: 20, columnas: 20 });
    assert(creadas2.length === 3, 'la cadena es idempotente en nodos');
    assert(
      gestorCadena.mundo.size === 7 && gestorCadena.conectores.size === conectoresAntes,
      'la cadena no duplica nodos ni conectores al repetirse',
    );
  }

  // --- Parcela v2: isla personal colgada de la casa, con casa espejo y puerta ---
  {
    const gestorP = new GestorMundo();
    gestorP.crearMundoInicial(GEN_RAIZ, 20, 20);
    const housingP = new HousingLocal('L1', new AlmacenTest());
    const casaP = sembrarCasaJugador({ gestor: gestorP, housing: housingP, ownerId: 'L1' });
    assert(casaP !== null, 'parcela: hay casa de la que colgar la isla');
    if (casaP) {
      const p1 = sembrarParcelaJugador({
        gestor: gestorP,
        housing: housingP,
        ownerId: 'L1',
        casa: casaP.casa,
      });
      assert(p1 !== null, 'sembrarParcelaJugador produce la parcela');
      if (p1) {
        const huella = huellaCasaEspejo(
          p1.parcela.filas,
          p1.parcela.columnas,
          casaP.casa.filas,
          casaP.casa.columnas,
        );
        assert(p1.parcela.id === 'parcela-v2-L1', 'la parcela es parcela-v2-{ownerId}');
        assert(
          p1.parcela.tipo === 'personal' && p1.parcela.ownerId === 'L1',
          'la parcela es personal y del dueño',
        );
        assert(p1.parcela.gen.nombre === 'isla' && p1.parcela.gen.version === 2, 'la parcela usa isla v2');
        assert(
          p1.parcela.filas === 50 && p1.parcela.columnas === 50,
          'la parcela es 50×50',
        );
        assert(p1.parcela.poblacion?.modo === 'ninguna', 'la parcela no tiene enemigos');
        assert(
          p1.portalIda.nodoOrigenId === casaP.casa.id &&
            p1.portalIda.nodoDestinoId === p1.parcela.id &&
            p1.portalIda.housingOwnerId === 'L1',
          'portal de ida: casa → parcela',
        );
        assert(
          p1.portalIda.filaD === huella.frente.fila && p1.portalIda.columnaD === huella.frente.columna,
          'la ida deja al jugador delante de la casa espejo, no en el centro',
        );
        assert(
          p1.portalPuerta.nodoOrigenId === p1.parcela.id &&
            p1.portalPuerta.nodoDestinoId === casaP.casa.id,
          'la puerta de la casa espejo entra en la casa',
        );
        assert(
          p1.portalPuerta.filaO === huella.puerta.fila &&
            p1.portalPuerta.columnaO === huella.puerta.columna,
          'el portal de la puerta nace en el muro sur de la huella',
        );
        assert(
          p1.portalVuelta.nodoOrigenId === casaP.casa.id &&
            p1.portalVuelta.nodoDestinoId === p1.parcela.id &&
            p1.portalVuelta.filaD === huella.frente.fila &&
            p1.portalVuelta.columnaD === huella.frente.columna,
          'la vuelta desde la casa sale otra vez delante de la puerta',
        );
        const frente = p1.parcela.celdas[huella.frente.fila][huella.frente.columna];
        assert(frente.esTransitable, 'el frente de la casa es transitable');
        assert(frente.tipoTerreno !== 'agua', 'el frente no es agua');
        assert(!frente.esPortal, 'el frente no es portal (sin bucle al llegar)');
        const puertaIsla = p1.parcela.celdas[huella.puerta.fila][huella.puerta.columna];
        assert(puertaIsla.esPortal, 'la puerta de la isla está marcada como portal');
        assert(
          p1.portalPuerta.filaD !== casaP.portal.filaD ||
            p1.portalPuerta.columnaD !== casaP.portal.columnaD,
          'la llegada desde la isla no pisa el portal raíz⇄casa',
        );
        assert(
          !gestorP.conectores.has('housing-parcela-L1-vuelta'),
          'no hay portal de vuelta por el centro de la isla',
        );

        const antes = gestorP.conectores.size;
        const p2 = sembrarParcelaJugador({
          gestor: gestorP,
          housing: housingP,
          ownerId: 'L1',
          casa: casaP.casa,
        });
        assert(
          p2 !== null && p2.parcela.id === p1.parcela.id && p2.portalIda.id === p1.portalIda.id,
          'sembrarParcelaJugador es idempotente',
        );
        assert(gestorP.conectores.size === antes, 'la segunda siembra no duplica conectores');

        const salida = gestorP.atravesar(p1.portalIda.id);
        assert(
          gestorP.nodoActivoId === p1.parcela.id &&
            salida.fila === huella.frente.fila &&
            salida.columna === huella.frente.columna,
          'atravesar la puerta deja al jugador en la isla, delante de su casa',
        );
        const entrada = gestorP.atravesar(p1.portalPuerta.id);
        assert(
          gestorP.nodoActivoId === casaP.casa.id && entrada.fila === p1.portalPuerta.filaD,
          'entrar por la puerta de la isla abre la casa',
        );
        const vuelta = gestorP.atravesar(p1.portalVuelta.id);
        assert(
          gestorP.nodoActivoId === p1.parcela.id &&
            vuelta.fila === huella.frente.fila &&
            vuelta.columna === huella.frente.columna,
          'salir de la casa por esa puerta devuelve a la isla, delante de la casa',
        );
        assert(
          !puedeEditarNodo(p1.parcela, 'L9') && puedeEditarNodo(p1.parcela, 'L1'),
          'solo el dueño edita su parcela; el invitado solo visita',
        );
      }
    }
  }

  console.log(`${ok}/${total} ok`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
