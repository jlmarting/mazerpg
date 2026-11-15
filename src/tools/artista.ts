import { Lienzo, paletaProyecto, planificarHoja, fragmentoMapeo, framesDeClase, ajustarPunto, bboxDeHoja, ESTADOS_CANONICOS, planificarAtlasPiezas, validarContratoPiezas, frameKeysConocidos, type IdFrame, type FrameHoja, type PiezasEntrada } from './artistaNucleo';
import { SpriteConfig } from '../core/SpriteConfig';

/**
 * Artista — editor pixelart (ronda 20261016a): pintar frames 32×32 con capas
 * (selección → capa nueva / traslado arrastrando, composición por orden), abrir
 * hojas del juego con su mapeo (`players.png` + sprites.json), ajustar rects
 * (sangrado) y exportar PNG + fragmentos de config. T3: modo pieza sobre el
 * fantasma del frame base, con atlas `pieces_v2` + contrato `piezas_v2.json`.
 * Shell DOM fino sobre el núcleo puro `artistaNucleo` (patrón Structor).
 */

type Herramienta = 'lapiz' | 'borrador' | 'cuentagotas' | 'seleccion';
type Modo = 'libre' | 'hoja' | 'pieza';
type MapeoSprite = typeof SpriteConfig.mapeo;

interface CapaGuardada {
  nombre: string;
  visible: boolean;
  datos: number[];
}

interface FrameGuardado extends IdFrame {
  activa: number;
  capas: CapaGuardada[];
  /** legacy v0: píxeles compuestos de un frame sin capas. */
  datos?: number[];
}

interface EdicionHoja {
  clave: string;
  datos: number[];
}

/** Un frame capturado de una pieza (T3): frameKey `clase_genero_estado_idx` + píxeles. */
interface FramePiezaGuardado {
  frameKey: string;
  datos: number[];
}

interface PiezaGuardada {
  ranura: string;
  generos: string[];
  frames: FramePiezaGuardado[];
}

interface Sesion {
  frames: FrameGuardado[];
  corriente: number;
  clase: string;
  genero: string;
  hojaEdiciones: EdicionHoja[];
  piezas?: Record<string, PiezaGuardada>;
}

const CLAVE_ALMACEN = 'mazerpg.artista.v0';
const CLASES = ['guerrero', 'explorador', 'mago'];
const TONO_INICIAL = '#000000';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

function descargar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

function canvasDeDatos(datos: Uint8ClampedArray, ancho = 32, alto = 32): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = ancho;
  c.height = alto;
  c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(datos), ancho, alto), 0, 0);
  return c;
}

/** Tonos únicos usados por un frame (hex `#rrggbb`, ignora transparentes). */
function tonosDeDatos(datos: Uint8ClampedArray | number[]): string[] {
  const vistos = new Set<string>();
  for (let i = 0; i < datos.length; i += 4) {
    if (datos[i + 3] === 0) continue;
    vistos.add('#' + [datos[i], datos[i + 1], datos[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''));
  }
  return [...vistos];
}

class Artista {
  private readonly lienzo = new Lienzo();
  private frames: (IdFrame & { activa: number; capas: CapaGuardada[] })[] = [];
  private corriente = 0;
  private herramienta: Herramienta = 'lapiz';
  private simetria = false;
  private onion = false;
  private tono: string | null = TONO_INICIAL;
  private clase = 'explorador';
  private genero = 'm';

  private modo: Modo = 'libre';
  private hojaNombre = '';
  private hojaCanvas: HTMLCanvasElement | null = null;
  private hojaCategoria: 'jugadores' | 'jugadoras' = 'jugadores';
  private hojaClase = 'explorador';
  private hojaFrames: FrameHoja[] = [];
  private hojaFrameActual = -1;
  private modificados = new Map<string, Uint8ClampedArray>();

  private seleccion: { x: number; y: number; w: number; h: number } | null = null;
  private marqueo: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private agarrado: { x0: number; y0: number } | null = null;

  /** T3 — modo pieza: piezas capturadas, clave en edición y fantasma del frame base. */
  private piezas: Record<string, PiezaGuardada> = {};
  private piezaClave = 'pieza-nueva';
  private piezaFrameKey = '';
  private fantasmaPieza: Uint8ClampedArray | null = null;

  /** Copia editable del mapeo real: los ajustes de rects se escriben aquí y se descargan. */
  private mapeoAjustado: MapeoSprite = structuredClone(SpriteConfig.mapeo);
  private zoomHoja = 2;
  private arrastre: {
    accion: 'mover' | 'redim';
    bordes: string[];
    ox: number; oy: number;
    x0: number; y0: number; w0: number; h0: number;
    x: number; y: number; w: number; h: number;
  } | null = null;

  private readonly canvas = $<HTMLCanvasElement>('editorCanvas');
  private readonly hojaView = $<HTMLCanvasElement>('hojaView');
  private readonly zoom = 16;
  private pintando = false;
  private timerGuardar = 0;

  constructor() {
    this.sesionInicial();
    this.construirPaleta();
    this.rellenarSelectEstados();
    this.rellenarSelectClases();
    this.wire();
    this.refrescar();
  }

  private sesionInicial(): void {
    try {
      const crudo = localStorage.getItem(CLAVE_ALMACEN);
      if (crudo) {
        const s = JSON.parse(crudo) as Sesion;
        this.frames = (s.frames ?? []).map((f) => {
          const capas: CapaGuardada[] = f.capas ?? [{ nombre: 'base', visible: true, datos: f.datos ?? [] }];
          return { estado: f.estado, indice: f.indice, activa: f.activa ?? 0, capas };
        });
        this.corriente = Math.min(Math.max(s.corriente ?? 0, 0), Math.max(this.frames.length - 1, 0));
        this.clase = s.clase ?? this.clase;
        this.genero = s.genero ?? this.genero;
        for (const ed of s.hojaEdiciones ?? []) this.modificados.set(ed.clave, new Uint8ClampedArray(ed.datos));
        this.piezas = s.piezas ?? {};
      }
    } catch (e) {
      console.warn('Artista: sesión guardada ilegible, arranco vacío', e);
      this.frames = [];
    }
    if (this.frames.length === 0) {
      this.corriente = 0;
      this.frames.push({ estado: 'idle', indice: 0, activa: 0, capas: [{ nombre: 'base', visible: true, datos: Array.from(new Uint8ClampedArray(32 * 32 * 4)) }] });
    }
  }

  private construirPaleta(): void {
    const contenedor = $<HTMLDivElement>('paleta');
    for (const tono of paletaProyecto()) {
      const sw = document.createElement('div');
      sw.className = 'swatch';
      sw.style.background = tono;
      sw.title = tono;
      sw.dataset.tono = tono;
      if (tono === this.tono) sw.classList.add('activo');
      sw.addEventListener('click', () => this.elegirTono(tono));
      contenedor.appendChild(sw);
    }
  }

  private rellenarSelectEstados(): void {
    const sel = $<HTMLSelectElement>('selEstado');
    for (const estado of ESTADOS_CANONICOS) {
      const op = document.createElement('option');
      op.value = estado;
      op.textContent = estado;
      sel.appendChild(op);
    }
  }

  private rellenarSelectClases(): void {
    const contenedor = $<HTMLDivElement>('filaClases');
    const fila = document.createElement('div');
    fila.style.display = 'flex';
    fila.style.gap = '6px';
    for (const clase of CLASES) {
      const b = document.createElement('button');
      b.textContent = clase;
      if (clase === this.clase) b.classList.add('activo');
      b.addEventListener('click', () => {
        this.clase = clase;
        contenedor.querySelectorAll('button').forEach((x) => x.classList.remove('activo'));
        b.classList.add('activo');
        this.guardarDiferido();
      });
      fila.appendChild(b);
    }
    contenedor.appendChild(fila);
  }

  private wire(): void {
    $('btnLapiz').addEventListener('click', () => this.elegirHerramienta('lapiz'));
    $('btnBorrador').addEventListener('click', () => this.elegirHerramienta('borrador'));
    $('btnCuentagotas').addEventListener('click', () => this.elegirHerramienta('cuentagotas'));
    $('btnSeleccion').addEventListener('click', () => this.elegirHerramienta('seleccion'));
    $('chkSimetria').addEventListener('change', (e) => { this.simetria = (e.target as HTMLInputElement).checked; });
    $('chkOnion').addEventListener('change', (e) => { this.onion = (e.target as HTMLInputElement).checked; this.refrescarDibujo(); });
    $('btnDeshacer').addEventListener('click', () => { this.lienzo.deshacer(); this.volcar(); this.refrescar(); });
    $('btnRehacer').addEventListener('click', () => { this.lienzo.rehacer(); this.volcar(); this.refrescar(); });
    $('btnLimpiar').addEventListener('click', () => {
      this.lienzo.cargar(new Uint8ClampedArray(32 * 32 * 4));
      this.seleccion = null;
      this.volcar();
      this.refrescar();
    });
    $('btnAddFrame').addEventListener('click', () => this.addFrame());
    $('btnDuplicar').addEventListener('click', () => this.duplicarFrame());
    $('btnEliminar').addEventListener('click', () => this.eliminarFrame());
    $('btnExportFrame').addEventListener('click', () => this.exportarFrame());
    $('btnExportHoja').addEventListener('click', () => this.exportarHoja());
    $('btnNuevo').addEventListener('click', () => {
      if (!window.confirm('Descartar todo y empezar de cero?')) return;
      this.frames = [{ estado: 'idle', indice: 0, activa: 0, capas: [{ nombre: 'base', visible: true, datos: Array.from(new Uint8ClampedArray(32 * 32 * 4)) }] }];
      this.corriente = 0;
      this.setModo('libre');
    });
    $('fileImport').addEventListener('change', (e) => this.importar((e.target as HTMLInputElement).files?.[0] ?? null));
    $<HTMLSelectElement>('selGenero').addEventListener('change', (e) => {
      this.genero = (e.target as HTMLSelectElement).value;
      this.guardarDiferido();
    });
    $('btnAbrirHoja').addEventListener('click', () => this.abrirHoja());
    $<HTMLSelectElement>('selHoja').addEventListener('change', () => { this.hojaNombre = ''; });
    $<HTMLSelectElement>('selClaseHoja').addEventListener('change', (e) => {
      this.hojaClase = (e.target as HTMLSelectElement).value;
      this.listarFramesHoja();
    });
    $('btnFramesLibres').addEventListener('click', () => this.setModo('libre'));
    $('btnExportarHojaEditada').addEventListener('click', () => this.exportarHojaEditada());
    $('btnCargarEnLibres').addEventListener('click', () => this.copiarAFrameLibre());

    // T3 — modo pieza
    $('btnModoPieza').addEventListener('click', () => this.entrarModoPieza());
    $('btnPiezaQuitar').addEventListener('click', () => this.quitarFramePieza());
    $('btnExportarPiezas').addEventListener('click', () => this.exportarPiezas());
    $<HTMLInputElement>('inpPiezaClave').addEventListener('change', (e) => {
      this.piezaClave = (e.target as HTMLInputElement).value.trim() || 'pieza-nueva';
      this.refrescarListaPiezas();
    });
    $<HTMLSelectElement>('selZoomHoja').addEventListener('change', (e) => { this.zoomHoja = Number((e.target as HTMLSelectElement).value); this.dibujarVistaHoja(); });
    $('btnDescargarConfig').addEventListener('click', () => this.descargarConfig());
    this.hojaView.addEventListener('pointerdown', (e) => this.hojaPointer(e, 'down'));
    this.hojaView.addEventListener('pointermove', (e) => this.hojaPointer(e, 'move'));
    this.wireSplitters();

    $('btnCapaNueva').addEventListener('click', () => { this.lienzo.agregarCapa('capa'); this.volcar(); this.refrescar(); });
    $('btnSubirCapa').addEventListener('click', () => { this.lienzo.subirCapa(); this.volcar(); this.refrescar(); });
    $('btnBajarCapa').addEventListener('click', () => { this.lienzo.bajarCapa(); this.volcar(); this.refrescar(); });
    $('btnAplanar').addEventListener('click', () => { this.lienzo.aplanar(); this.seleccion = null; this.volcar(); this.refrescar(); });
    $('btnSeleccionACapa').addEventListener('click', () => this.seleccionACapa());

    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.pintando = true;
      const celda = this.celdaDe(e);
      if (celda) this.aplicarEntrada(e, celda);
    });
    c.addEventListener('pointermove', (e) => this.seguir(e));
    window.addEventListener('pointerup', (e) => {
      void e;
      this.soltar();
      if (this.arrastre) this.hojaCommit();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.seleccion = null;
        this.marqueo = null;
        this.refrescarDibujo();
        return;
      }
      this.hojaTecla(e);
    });
  }

  /** Splitters arrastrables: sidebar y reparto lienzo↔hoja. */
  private wireSplitters(): void {
    const arrastrar = (split: HTMLElement, base: () => HTMLElement, minimo: number): void => {
      split.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const x0 = e.clientX;
        const ancho0 = base().offsetWidth;
        split.classList.add('activo');
        const mueve = (ev: PointerEvent): void => {
          const w = Math.max(minimo, ancho0 + ev.clientX - x0);
          base().style.width = `${w}px`;
          base().style.flex = `0 0 ${w}px`;
        };
        const suelta = (): void => {
          split.classList.remove('activo');
          window.removeEventListener('pointermove', mueve);
          window.removeEventListener('pointerup', suelta);
        };
        window.addEventListener('pointermove', mueve);
        window.addEventListener('pointerup', suelta);
      });
    };
    arrastrar($('splitSide'), () => $<HTMLDivElement>('sidebar'), 220);
    arrastrar($('splitMain'), () => $<HTMLDivElement>('lienzoZone'), 240);
  }

  private elegirHerramienta(h: Herramienta): void {
    this.herramienta = h;
    for (const [id, tool] of [
      ['btnLapiz', 'lapiz'], ['btnBorrador', 'borrador'], ['btnCuentagotas', 'cuentagotas'], ['btnSeleccion', 'seleccion'],
    ] as const) {
      $(id).classList.toggle('activo', tool === h);
    }
  }

  private elegirTono(tono: string): void {
    this.tono = tono;
    document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('activo', (s as HTMLElement).dataset.tono === tono));
  }

  private celdaDe(e: PointerEvent | MouseEvent): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * 32);
    const y = Math.floor(((e.clientY - r.top) / r.height) * 32);
    if (x < 0 || x > 31 || y < 0 || y > 31) return null;
    return { x, y };
  }

  /** Punto de hoja bajo el puntero (coords de hoja, ya sin zoom). */
  private puntoHoja(e: PointerEvent): { x: number; y: number } {
    const r = this.hojaView.getBoundingClientRect();
    return {
      x: Math.round((e.clientX - r.left) / r.width * this.hojaView.width / this.zoomHoja),
      y: Math.round((e.clientY - r.top) / r.height * this.hojaView.height / this.zoomHoja),
    };
  }

  private soltar(): void {
    this.pintando = false;
    if (this.marqueo) {
      const m = this.marqueo;
      this.marqueo = null;
      const x = Math.min(m.x0, m.x1), y = Math.min(m.y0, m.y1);
      const w = Math.abs(m.x1 - m.x0) + 1, h = Math.abs(m.y1 - m.y0) + 1;
      this.seleccion = w > 1 || h > 1 ? { x, y, w, h } : null;
      this.refrescarDibujo();
      $<HTMLDivElement>('status').textContent = this.seleccion
        ? `selección (${x}, ${y}, ${w}×${h}) — arrastra dentro para mover · « → capa nueva» para separar`
        : 'selección vacía';
      return;
    }
    if (this.agarrado) {
      const s = this.seleccion;
      const dx = this.acumulado.dx, dy = this.acumulado.dy;
      this.acumulado = { dx: 0, dy: 0 };
      this.agarrado = null;
      if (s && (dx !== 0 || dy !== 0)) {
        this.lienzo.trasladarRegion({ x: s.x - dx, y: s.y - dy, w: s.w, h: s.h }, dx, dy);
        this.volcar();
        this.guardarDiferido();
        this.refrescar();
        $<HTMLDivElement>('status').textContent = `selección movida a (${s.x}, ${s.y}, ${s.w}×${s.h})`;
      }
    }
  }

  /** Traslado acumulado del arrastre de selección (incremental, por evento). */
  private acumulado = { dx: 0, dy: 0 };

  private seguir(e: PointerEvent | MouseEvent): void {
    const celda = this.celdaDe(e);
    const status = $<HTMLDivElement>('status');
    if (!celda) { status.textContent = `${this.contextoActual()} — ${this.modo === 'hoja' ? 'editando hoja del juego' : 'frames libres'}`; return; }
    if (this.herramienta === 'seleccion') {
      if (this.marqueo) {
        this.marqueo.x1 = celda.x;
        this.marqueo.y1 = celda.y;
        this.refrescarDibujo();
        return;
      }
      if (this.agarrado) {
        const dx = celda.x - this.agarrado.x0;
        const dy = celda.y - this.agarrado.y0;
        const s = this.seleccion;
        if (s) {
          s.x = Math.min(31, Math.max(0, s.x + dx));
          s.y = Math.min(31, Math.max(0, s.y + dy));
          this.acumulado.dx += dx;
          this.acumulado.dy += dy;
          this.agarrado = { x0: celda.x, y0: celda.y };
          this.refrescarDibujo();
        }
        return;
      }
      status.textContent = 'arrastra para seleccionar · arrastrar dentro de la selección la traslada';
      return;
    }
    const hex = this.lienzo.cuentagotas(celda.x, celda.y);
    status.textContent = `${this.contextoActual()} · (${celda.x}, ${celda.y}) ${hex ?? 'transparente'}`;
    if (this.pintando) this.pincel(e as PointerEvent, celda);
  }

  /** Entrada del puntero (pointerdown): selección (marqueo/agarrado) o pincel. */
  private aplicarEntrada(e: PointerEvent, celda: { x: number; y: number }): void {
    if (this.herramienta === 'seleccion') {
      const s = this.seleccion;
      if (s && celda.x >= s.x && celda.x < s.x + s.w && celda.y >= s.y && celda.y < s.y + s.h) {
        this.agarrado = { x0: celda.x, y0: celda.y };
        this.acumulado = { dx: 0, dy: 0 };
        return;
      }
      this.seleccion = null;
      this.marqueo = { x0: celda.x, y0: celda.y, x1: celda.x, y1: celda.y };
      this.refrescarDibujo();
      return;
    }
    this.pincel(e, celda);
  }

  private pincel(e: PointerEvent, celda: { x: number; y: number }): void {
    const borradorForzado = e.button === 2;
    if (this.herramienta === 'cuentagotas' && !borradorForzado) {
      const hex = this.lienzo.cuentagotas(celda.x, celda.y);
      if (hex) this.elegirTono(hex);
      return;
    }
    if (this.herramienta === 'borrador' || borradorForzado) {
      this.lienzo.borrar(celda.x, celda.y, this.simetria);
    } else {
      if (!this.tono) { $<HTMLDivElement>('status').textContent = 'elige un tono de la paleta'; return; }
      this.lienzo.pintar(celda.x, celda.y, this.tono, this.simetria);
    }
    this.volcar();
    this.refrescarDibujo();
    this.guardarDiferido();
  }

  private seleccionACapa(): void {
    const s = this.seleccion;
    if (!s) { $<HTMLDivElement>('status').textContent = 'selección vacía: arrastra con la herramienta Selección'; return; }
    if (this.lienzo.extraerCapa({ x: s.x, y: s.y, w: s.w, h: s.h }, 'piezas')) {
      this.seleccion = null;
      this.volcar();
      this.refrescar();
    }
  }

  private contextoActual(): string {
    if (this.modo === 'pieza') return `pieza «${this.piezaClave}» · ${this.piezaFrameKey}`;
    if (this.modo === 'hoja' && this.hojaFrameActual >= 0) {
      const f = this.hojaFrames[this.hojaFrameActual];
      if (f) return `${this.hojaClase}:${f.estado}_${f.indice}`;
    }
    const f = this.frames[this.corriente];
    return f ? `${this.clase}:${f.estado}_${f.indice} (libre)` : 'libre';
  }

  /** Persiste el lienzo en el destino del modo actual (frame libre, edición de hoja o pieza). */
  private volcar(): void {
    if (this.modo === 'pieza' && this.piezaClave && this.piezaFrameKey) {
      const pieza = this.piezas[this.piezaClave] ?? { ranura: 'pelo', generos: ['m'], frames: [] };
      const existente = pieza.frames.find((f) => f.frameKey === this.piezaFrameKey);
      const datos = Array.from(this.lienzo.clonar());
      if (existente) existente.datos = datos;
      else pieza.frames.push({ frameKey: this.piezaFrameKey, datos });
      this.piezas[this.piezaClave] = pieza;
      return;
    }
    if (this.modo === 'hoja' && this.hojaFrameActual >= 0) {
      const f = this.hojaFrames[this.hojaFrameActual];
      this.modificados.set(`${this.hojaClase}@${f.estado}_${f.indice}`, this.lienzo.clonar());
      return;
    }
    if (!this.frames[this.corriente]) return;
    const { capas, activa } = this.lienzo.capasYActiva();
    this.frames[this.corriente].capas = capas.map((c) => ({ nombre: c.nombre, visible: c.visible, datos: Array.from(c.datos) }));
    this.frames[this.corriente].activa = activa;
  }

  private setModo(m: Modo): void {
    this.modo = m;
    $('btnFramesLibres').classList.toggle('activo', m === 'libre');
    if (m === 'libre') this.elegirFrame(this.corriente);
    else this.refrescar();
    this.marcarPaso(m === 'pieza' ? 'gPieza' : 'gHoja');
  }

  private async abrirHoja(): Promise<void> {
    const sel = $<HTMLSelectElement>('selHoja');
    const nombre = sel.value;
    if (nombre === this.hojaNombre) return;
    this.hojaNombre = nombre;
    this.hojaCategoria = nombre === 'players_f' ? 'jugadoras' : 'jugadores';
    try {
      const img = new Image();
      img.src = `./sprites/${nombre === 'players_f' ? 'players_f' : 'players'}.png`;
      await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error(`no se pudo cargar ${img.src}`)); });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')?.drawImage(img, 0, 0);
      this.hojaCanvas = c;
      const clases = Object.keys((SpriteConfig.mapeo as Record<string, Record<string, unknown>>)[this.hojaCategoria] ?? {});
      const selClase = $<HTMLSelectElement>('selClaseHoja');
      selClase.innerHTML = '';
      for (const clase of clases) {
        const op = document.createElement('option');
        op.value = clase;
        op.textContent = clase;
        selClase.appendChild(op);
      }
      this.hojaClase = clases.includes(this.hojaClase) ? this.hojaClase : (clases[0] ?? this.hojaClase);
      selClase.value = this.hojaClase;
      this.listarFramesHoja();
      this.dibujarVistaHoja();
      $<HTMLDivElement>('status').textContent = `hoja abierta: ${img.naturalWidth}×${img.naturalHeight}`;
    } catch (e) {
      console.error('Artista: fallo abriendo la hoja', e);
      $<HTMLDivElement>('status').textContent = 'no se pudo abrir la hoja';
      return;
    }
  }

  private listarFramesHoja(): void {
    this.hojaFrames = framesDeClase(this.mapeoAjustado, this.hojaCategoria, this.hojaClase);
    const cont = $<HTMLDivElement>('listaFramesHoja');
    cont.innerHTML = '';
    this.hojaFrames.forEach((f, i) => {
      const mini = document.createElement('canvas');
      mini.className = 'mini';
      mini.width = 32;
      mini.height = 32;
      if (i === this.hojaFrameActual && this.modo === 'hoja') mini.classList.add('activo');
      const mod = this.modificados.has(`${this.hojaClase}@${f.estado}_${f.indice}`);
      mini.title = `${f.estado}_${f.indice}${mod ? ' (editado)' : ''}`;
      mini.addEventListener('click', () => this.elegirFrameHoja(i));
      if (this.hojaCanvas) {
        const octx = mini.getContext('2d');
        if (octx) {
          octx.imageSmoothingEnabled = false;
          octx.drawImage(this.hojaCanvas, f.rect.x, f.rect.y, f.rect.w, f.rect.h, 0, 0, 32, 32);
        }
      }
      cont.appendChild(mini);
    });
    this.refrescarDibujo();
  }

  private elegirFrameHoja(i: number): void {
    const f = this.hojaFrames[i];
    if (!f) return;
    this.hojaFrameActual = i;
    this.modo = 'hoja';
    const clave = `${this.hojaClase}@${f.estado}_${f.indice}`;
    const editado = this.modificados.get(clave);
    if (editado) {
      this.lienzo.cargar(editado);
    } else if (this.hojaCanvas) {
      const octx = this.hojaCanvas.getContext('2d');
      if (octx) this.lienzo.cargar(octx.getImageData(f.rect.x, f.rect.y, f.rect.w, f.rect.h).data);
    }
    this.seleccion = null;
    this.refrescar();
  }

  private copiarAFrameLibre(): void {
    const compuesto = this.lienzo.clonar();
    this.frames.push({ estado: 'libre', indice: this.frames.length, activa: 0, capas: [{ nombre: 'base', visible: true, datos: Array.from(compuesto) }] });
    this.modo = 'libre';
    this.corriente = this.frames.length - 1;
    this.lienzo.restaurar([{ nombre: 'base', visible: true, datos: compuesto }], 0);
    this.refrescar();
  }

  private elegirFrame(i: number): void {
    this.corriente = i;
    this.modo = 'libre';
    const f = this.frames[i];
    this.lienzo.restaurar(f.capas.map((c) => ({ nombre: c.nombre, visible: c.visible, datos: new Uint8ClampedArray(c.datos) })), f.activa);
    this.seleccion = null;
    this.refrescar();
  }

  private addFrame(): void {
    const estado = $<HTMLSelectElement>('selEstado').value;
    const max = this.frames.filter((f) => f.estado === estado).reduce((m, f) => Math.max(m, f.indice), -1);
    this.frames.push({ estado, indice: max + 1, activa: 0, capas: [{ nombre: 'base', visible: true, datos: Array.from(new Uint8ClampedArray(32 * 32 * 4)) }] });
    this.corriente = this.frames.length - 1;
    this.lienzo.restaurar([{ nombre: 'base', visible: true, datos: new Uint8ClampedArray(32 * 32 * 4) }], 0);
    this.modo = 'libre';
    this.guardarDiferido();
    this.refrescar();
  }

  private duplicarFrame(): void {
    const f = this.frames[this.corriente];
    if (!f) return;
    this.frames.push({ estado: f.estado, indice: f.indice + 1, activa: f.activa, capas: f.capas.map((c) => ({ ...c, datos: [...c.datos] })) });
    this.corriente = this.frames.length - 1;
    this.lienzo.restaurar(f.capas.map((c) => ({ nombre: c.nombre, visible: c.visible, datos: new Uint8ClampedArray(c.datos) })), f.activa);
    this.modo = 'libre';
    this.guardarDiferido();
    this.refrescar();
  }

  private eliminarFrame(): void {
    if (this.frames.length <= 1) { $<HTMLDivElement>('status').textContent = 'debe quedar al menos un frame'; return; }
    this.frames.splice(this.corriente, 1);
    this.corriente = Math.min(this.corriente, this.frames.length - 1);
    this.elegirFrame(this.corriente);
  }

  private refrescarDibujo(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const off = document.createElement('canvas');
    off.width = 32;
    off.height = 32;
    const octx = off.getContext('2d');
    if (!octx) return;

    if (this.onion) {
      const previo = this.framePrecedente();
      if (previo) {
        octx.putImageData(new ImageData(new Uint8ClampedArray(previo), 32, 32), 0, 0);
        ctx.globalAlpha = 0.25;
        ctx.drawImage(off, 0, 0, this.canvas.width, this.canvas.height);
        ctx.globalAlpha = 1;
      }
    }

    // T3 — fantasma del frame base bajo la pieza (referencia de alineación, no se exporta)
    if (this.modo === 'pieza' && this.fantasmaPieza) {
      octx.putImageData(new ImageData(new Uint8ClampedArray(this.fantasmaPieza), 32, 32), 0, 0);
      ctx.globalAlpha = 0.35;
      ctx.drawImage(off, 0, 0, this.canvas.width, this.canvas.height);
      ctx.globalAlpha = 1;
      octx.clearRect(0, 0, 32, 32);
    }

    octx.clearRect(0, 0, 32, 32);
    octx.putImageData(new ImageData(new Uint8ClampedArray(this.lienzo.clonar()), 32, 32), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, this.canvas.width, this.canvas.height);

    if (this.seleccion) {
      ctx.strokeStyle = '#ffffff';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1;
      ctx.strokeRect(this.seleccion.x * this.zoom + 0.5, this.seleccion.y * this.zoom + 0.5, this.seleccion.w * this.zoom, this.seleccion.h * this.zoom);
      ctx.setLineDash([]);
    }
    if (this.marqueo) {
      const x = Math.min(this.marqueo.x0, this.marqueo.x1), y = Math.min(this.marqueo.y0, this.marqueo.y1);
      const w = Math.abs(this.marqueo.x1 - this.marqueo.x0) + 1, h = Math.abs(this.marqueo.y1 - this.marqueo.y0) + 1;
      ctx.strokeStyle = '#00ffff';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x * this.zoom + 0.5, y * this.zoom + 0.5, w * this.zoom, h * this.zoom);
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 32; i++) {
      ctx.beginPath();
      ctx.moveTo(i * this.zoom + 0.5, 0);
      ctx.lineTo(i * this.zoom + 0.5, this.canvas.height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * this.zoom + 0.5);
      ctx.lineTo(this.canvas.width, i * this.zoom + 0.5);
      ctx.stroke();
    }
  }

  private canvasDeCapas(capas: { nombre: string; visible: boolean; datos: number[] | Uint8ClampedArray }[]): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    for (const capa of capas) {
      if (!capa.visible) continue;
      ctx.drawImage(canvasDeDatos(capa.datos as Uint8ClampedArray), 0, 0);
    }
    return c;
  }

  private framePrecedente(): Uint8ClampedArray | null {
    if (this.modo === 'hoja' && this.hojaFrameActual >= 0) {
      const f = this.hojaFrames[this.hojaFrameActual];
      if (!f) return null;
      const editado = this.modificados.get(`${this.hojaClase}@${f.estado}_${f.indice - 1}`);
      if (editado) return editado;
      const previo = this.hojaFrames[this.hojaFrameActual - 1];
      if (!previo || previo.estado !== f.estado) return null;
      const octx = this.hojaCanvas?.getContext('2d');
      return octx ? octx.getImageData(previo.rect.x, previo.rect.y, previo.rect.w, previo.rect.h).data : null;
    }
    const f = this.frames[this.corriente];
    const idx = this.frames.findIndex((x) => x.estado === f.estado && x.indice === f.indice - 1);
    if (idx < 0 || idx === this.corriente) return null;
    return this.canvasDeCapas(this.frames[idx].capas).getContext('2d')?.getImageData(0, 0, 32, 32).data ?? null;
  }

  /** Vista de hoja: imagen + rejilla + rects (activo en amarillo; preview durante arrastre). */
  private dibujarVistaHoja(): void {
    if (!this.hojaCanvas) return;
    const caja = bboxDeHoja(this.mapeoAjustado, this.hojaCategoria);
    const ancho = Math.max(caja.ancho, 32);
    const alto = Math.max(caja.alto, 32);
    this.hojaView.width = ancho * this.zoomHoja;
    this.hojaView.height = alto * this.zoomHoja;
    const ctx = this.hojaView.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.hojaView.width, this.hojaView.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.hojaCanvas, 0, 0, ancho, alto, 0, 0, this.hojaView.width, this.hojaView.height);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    for (let x = 0; x <= ancho; x += 32) { ctx.beginPath(); ctx.moveTo(x * this.zoomHoja + 0.5, 0); ctx.lineTo(x * this.zoomHoja + 0.5, this.hojaView.height); ctx.stroke(); }
    for (let y = 0; y <= alto; y += 32) { ctx.beginPath(); ctx.moveTo(0, y * this.zoomHoja + 0.5); ctx.lineTo(this.hojaView.width, y * this.zoomHoja + 0.5); ctx.stroke(); }
    this.hojaFrames.forEach((f, i) => {
      const activo = i === this.hojaFrameActual;
      const r = activo && this.arrastre ? this.arrastre : f.rect;
      ctx.strokeStyle = activo ? '#ffff00' : '#00c8ff';
      ctx.lineWidth = activo ? 3 : 1.5;
      ctx.strokeRect(r.x * this.zoomHoja + 0.5, r.y * this.zoomHoja + 0.5, r.w * this.zoomHoja, r.h * this.zoomHoja);
      if (activo) $<HTMLDivElement>('ajusteOut').textContent = `${f.estado}_${f.indice} → (x=${r.x}, y=${r.y}, ${r.w}×${r.h})`;
    });
  }

  /** Punto de hoja bajo el puntero (duplicado eliminado). */
  private hojaPointer(e: PointerEvent, fase: 'down' | 'move'): void {
    if (!this.hojaCanvas || this.hojaFrames.length === 0) return;
    const p = this.puntoHoja(e);
    const tol = 6 / this.zoomHoja;
    if (fase === 'down') {
      const activo = this.hojaFrames[this.hojaFrameActual];
      let dentro: number = activo && p.x >= activo.rect.x - tol && p.x <= activo.rect.x + activo.rect.w + tol && p.y >= activo.rect.y - tol && p.y <= activo.rect.y + activo.rect.h + tol
        ? this.hojaFrameActual
        : this.hojaFrames.findIndex((f) => p.x >= f.rect.x && p.x < f.rect.x + f.rect.w + tol && p.y >= f.rect.y && p.y < f.rect.y + f.rect.h + tol);
      if (dentro === -1) {
        dentro = this.hojaFrames.findIndex((f) => p.x >= f.rect.x && p.x < f.rect.x + f.rect.w && p.y >= f.rect.y && p.y < f.rect.y + f.rect.h);
        if (dentro === -1) { $<HTMLDivElement>('ajusteOut').textContent = ''; return; }
        this.elegirFrameHoja(dentro);
      } else if (dentro !== this.hojaFrameActual) {
        this.elegirFrameHoja(dentro);
      }
      const r = this.hojaFrames[this.hojaFrameActual].rect;
      const enW = Math.abs(p.x - r.x) <= tol, enE = Math.abs(p.x - (r.x + r.w)) <= tol;
      const enN = Math.abs(p.y - r.y) <= tol, enS = Math.abs(p.y - (r.y + r.h)) <= tol;
      const interior = p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
      const bordes: string[] = [];
      if (enN) bordes.push('n'); if (enS) bordes.push('s'); if (enW) bordes.push('o'); if (enE) bordes.push('e');
      if (bordes.length === 0 && !interior && dentro !== this.hojaFrameActual) return;
      try { this.hojaView.setPointerCapture(e.pointerId); } catch { /* capture no disponible: el arrastre vive mientras esté dentro */ }
      this.arrastre = {
        accion: bordes.length > 0 ? 'redim' : 'mover', bordes,
        ox: p.x, oy: p.y,
        x0: r.x, y0: r.y, w0: r.w, h0: r.h,
        x: r.x, y: r.y, w: r.w, h: r.h,
      };
      this.dibujarVistaHoja();
      return;
    }
    if (!this.arrastre) return;
    const a = this.arrastre;
    if (a.accion === 'mover') {
      a.x = Math.max(0, a.x0 + (p.x - a.ox));
      a.y = Math.max(0, a.y0 + (p.y - a.oy));
    } else {
      let x = a.x0, y = a.y0, w = a.w0, h = a.h0;
      if (a.bordes.includes('e')) w = Math.max(8, Math.round((p.x - a.x0)));
      if (a.bordes.includes('s')) h = Math.max(8, Math.round((p.y - a.y0)));
      if (a.bordes.includes('o')) { x = Math.max(0, Math.round(p.x)); w = Math.max(8, Math.round(a.x0 + a.w0 - Math.min(p.x, a.x0 + a.w0 - 8))); }
      if (a.bordes.includes('n')) { y = Math.max(0, Math.round(p.y)); h = Math.max(8, Math.round(a.y0 + a.h0 - Math.min(p.y, a.y0 + a.h0 - 8))); }
      a.x = x; a.y = y; a.w = w; a.h = h;
    }
    this.dibujarVistaHoja();
  }

  /** Confirma el rect pendiente en la copia inmutable del mapeo y re-slicea. */
  private hojaCommit(): void {
    const a = this.arrastre;
    this.arrastre = null;
    const f = this.hojaFrames[this.hojaFrameActual];
    if (!a || !f) { this.dibujarVistaHoja(); return; }
    if (a.x === f.rect.x && a.y === f.rect.y && a.w === f.rect.w && a.h === f.rect.h) {
      this.dibujarVistaHoja();
      return;
    }
    this.mapeoAjustado = ajustarPunto(this.mapeoAjustado, this.hojaCategoria, this.hojaClase, f.estado, f.indice, { x: Math.round(a.x), y: Math.round(a.y), w: Math.round(a.w), h: Math.round(a.h) }) as unknown as MapeoSprite;
    this.listarFramesHoja();
    this.refrescarDibujo();
    this.dibujarVistaHoja();
    $<HTMLDivElement>('ajusteOut').textContent = `OK ${f.estado}_${f.indice} → (x=${Math.round(a.x)}, y=${Math.round(a.y)}, ${Math.round(a.w)}×${Math.round(a.h)})`;
  }

  private hojaTecla(e: KeyboardEvent): void {
    if (this.modo !== 'hoja' || this.hojaFrameActual < 0 || this.arrastre) return;
    const paso = e.shiftKey ? 8 : 1;
    const d: Record<string, [number, number]> = { ArrowUp: [0, -paso], ArrowDown: [0, paso], ArrowLeft: [-paso, 0], ArrowRight: [paso, 0] };
    const delta = d[e.key];
    if (!delta) return;
    e.preventDefault();
    const f = this.hojaFrames[this.hojaFrameActual];
    if (!f) return;
    this.mapeoAjustado = ajustarPunto(this.mapeoAjustado, this.hojaCategoria, this.hojaClase, f.estado, f.indice, { x: f.rect.x + delta[0], y: f.rect.y + delta[1], w: f.rect.w, h: f.rect.h }) as unknown as MapeoSprite;
    this.listarFramesHoja();
    this.refrescarDibujo();
    this.dibujarVistaHoja();
  }

  private descargarConfig(): void {
    const doc = { recursos: SpriteConfig.recursos, mapeo: this.mapeoAjustado };
    descargar(new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' }), 'sprites.json');
    $<HTMLDivElement>('ajusteOut').textContent = 'sprites.json descargado (sustituye src/config/sprites.json si te vale)';
  }

  private refrescarListaFrames(): void {
    const cont = $<HTMLDivElement>('listaFrames');
    cont.innerHTML = '';
    const orden = [...this.frames].sort((a, b) =>
      ESTADOS_CANONICOS.indexOf(a.estado) - ESTADOS_CANONICOS.indexOf(b.estado) || a.indice - b.indice);
    for (const f of orden) {
      const idx = this.frames.indexOf(f);
      const mini = document.createElement('canvas');
      mini.className = 'mini';
      mini.width = 32;
      mini.height = 32;
      if (this.modo === 'libre' && idx === this.corriente) mini.classList.add('activo');
      mini.title = `${f.estado}_${f.indice}`;
      mini.addEventListener('click', () => this.elegirFrame(idx));
      const ctx = mini.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.canvasDeCapas(f.capas), 0, 0);
      }
      cont.appendChild(mini);
    }
  }

  private refrescarPanelCapas(): void {
    const cont = $<HTMLDivElement>('listaCapas');
    cont.innerHTML = '';
    const { capas, activa } = this.lienzo.capasYActiva();
    // de delante (frente de composición) hacia atrás
    for (let i = capas.length - 1; i >= 0; i--) {
      const fila = document.createElement('div');
      fila.className = 'fila';
      fila.style.marginTop = '4px';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = capas[i].visible;
      chk.addEventListener('change', () => {
        this.lienzo.conmutarVisible(i, (chk as HTMLInputElement).checked);
        this.volcar();
        this.refrescar();
      });
      const nombre = document.createElement('span');
      nombre.textContent = i === activa ? `▶ ${capas[i].nombre}` : `  ${capas[i].nombre}`;
      nombre.style.cursor = 'pointer';
      nombre.style.fontSize = '12px';
      nombre.addEventListener('click', () => {
        this.lienzo.cambiarCapa(i);
        this.refrescarPanelCapas();
      });
      fila.appendChild(chk);
      fila.appendChild(nombre);
      cont.appendChild(fila);
    }
  }

  private refrescar(): void {
    $<HTMLSelectElement>('selGenero').value = this.genero;
    const donde = this.modo === 'hoja' ? 'editando hoja del juego' : this.modo === 'pieza' ? 'modo pieza (fantasma de base, no se exporta)' : 'frames libres';
    $<HTMLDivElement>('status').textContent = `${this.contextoActual()} — ${donde}`;
    const vacia = document.getElementById('hojaVacia');
    if (vacia) vacia.style.display = this.hojaCanvas ? 'none' : 'block';
    this.refrescarDibujo();
    this.refrescarListaFrames();
    this.refrescarPanelCapas();
    this.refrescarListaPiezas();
    if (this.hojaCanvas) this.dibujarVistaHoja();
    if (this.hojaCanvas) this.listarFramesHoja();
    this.guardarDiferido();
  }

  /** Resalta el grupo del flujo activo en la barra lateral (guía visual del paso). */
  private marcarPaso(id: string): void {
    for (const g of document.querySelectorAll<HTMLElement>('#sidebar .grupo')) g.classList.remove('grupoActivo');
    const objetivo = document.getElementById(id);
    if (objetivo) objetivo.classList.add('grupoActivo');
  }

  private guardarDiferido(): void {
    window.clearTimeout(this.timerGuardar);
    this.timerGuardar = window.setTimeout(() => {
      try {
        const s: Sesion = {
          frames: this.frames.map((f) => ({ estado: f.estado, indice: f.indice, activa: f.activa, capas: f.capas })),
          corriente: this.corriente,
          clase: this.clase,
          genero: this.genero,
          hojaEdiciones: [...this.modificados.entries()].map(([clave, datos]) => ({ clave, datos: Array.from(datos) })),
          piezas: this.piezas,
        };
        localStorage.setItem(CLAVE_ALMACEN, JSON.stringify(s));
      } catch (e) {
        console.warn('Artista: no se pudo autosaveguardar', e);
      }
    }, 500);
  }

  async exportarFrame(): Promise<void> {
    const modoHoja = this.modo === 'hoja' && this.hojaFrameActual >= 0;
    const datos = this.lienzo.clonar();
    const nombre = modoHoja ? `${this.hojaClase}_${this.hojaFrames[this.hojaFrameActual].estado}_${this.hojaFrames[this.hojaFrameActual].indice}.png`
      : `frame_${this.clase}_${this.genero}_${this.frames[this.corriente].estado}_${this.frames[this.corriente].indice}.png`;
    const off = canvasDeDatos(datos);
    await new Promise<void>((ok) => off.toBlob((b) => { if (b) descargar(b, nombre); ok(); }, 'image/png'));
  }

  private exportarHoja(): void {
    const ids = this.frames.map((f) => ({ estado: f.estado, indice: f.indice }));
    const plan = planificarHoja(ids);
    const off = document.createElement('canvas');
    off.width = Math.max(plan.ancho, 32);
    off.height = Math.max(plan.alto, 32);
    const octx = off.getContext('2d');
    if (!octx) return;
    for (const fila of plan.filas) {
      fila.celdas.forEach((celda, i) => {
        const f = this.frames.find((x) => x.estado === fila.estado && x.indice === i);
        if (!f) return;
        octx.drawImage(this.canvasDeCapas(f.capas), celda.x, celda.y);
      });
    }
    const categoria = this.genero === 'f' ? 'jugadoras' : 'jugadores';
    const imagen = $<HTMLSelectElement>('selGenero').selectedOptions[0].text;
    const frag = { [categoria]: { [this.clase]: fragmentoMapeo(plan, { imagen }) } };
    $<HTMLPreElement>('mapeoOut').textContent = JSON.stringify(frag, null, 1);
    off.toBlob((b) => { if (b) descargar(b, `hoja_${this.clase}_${this.genero}_v2.png`); });
    descargar(new Blob([JSON.stringify(frag, null, 1)], { type: 'application/json' }), `mapeo_${this.clase}_${this.genero}_v2.json`);
  }

  private exportarHojaEditada(): void {
    if (!this.hojaCanvas) { $<HTMLDivElement>('status').textContent = 'abre primero una hoja del juego'; return; }
    const off = document.createElement('canvas');
    off.width = this.hojaCanvas.width;
    off.height = this.hojaCanvas.height;
    const octx = off.getContext('2d');
    if (!octx) return;
    octx.drawImage(this.hojaCanvas, 0, 0);
    for (const f of this.hojaFrames) {
      const editado = this.modificados.get(`${this.hojaClase}@${f.estado}_${f.indice}`);
      if (!editado) continue;
      octx.drawImage(canvasDeDatos(editado, f.rect.w, f.rect.h), f.rect.x, f.rect.y);
    }
    off.toBlob((b) => { if (b) descargar(b, `${this.hojaNombre}_editada.png`); });
  }

  /* ================= T3 — modo pieza ================= */

  /** Entra en modo pieza sobre el frame de hoja abierto: fantasma = píxeles del frame base. */
  private entrarModoPieza(): void {
    const status = $<HTMLDivElement>('status');
    if (this.hojaFrameActual < 0 || !this.hojaCanvas) {
      status.textContent = 'abre una hoja del juego y elige un frame como base de la pieza';
      return;
    }
    const f = this.hojaFrames[this.hojaFrameActual];
    if (!f) return;
    const genero = this.hojaCategoria === 'jugadoras' ? 'f' : 'm';
    this.piezaClave = $<HTMLInputElement>('inpPiezaClave').value.trim() || 'pieza-nueva';
    this.piezaFrameKey = `${this.hojaClase}_${genero}_${f.estado}_${f.indice}`;

    const pieza: PiezaGuardada = this.piezas[this.piezaClave] ?? { ranura: 'pelo', generos: ['m'], frames: [] };
    pieza.ranura = $<HTMLSelectElement>('selPiezaRanura').value;
    const generoPieza = $<HTMLSelectElement>('selPiezaGenero').value;
    pieza.generos = generoPieza === 'ambos' ? ['m', 'f'] : [generoPieza];

    const clave = `${this.hojaClase}@${f.estado}_${f.indice}`;
    const editado = this.modificados.get(clave);
    const hoctx = this.hojaCanvas.getContext('2d');
    this.fantasmaPieza = editado
      ? new Uint8ClampedArray(editado)
      : (hoctx ? new Uint8ClampedArray(hoctx.getImageData(f.rect.x, f.rect.y, f.rect.w, f.rect.h).data) : null);

    const existente = pieza.frames.find((x) => x.frameKey === this.piezaFrameKey);
    this.lienzo.cargar(existente ? new Uint8ClampedArray(existente.datos) : new Uint8ClampedArray(32 * 32 * 4));
    this.piezas[this.piezaClave] = pieza;
    this.modo = 'pieza';
    this.seleccion = null;
    this.marcarPaso('gPieza');
    this.refrescar();
    status.textContent = `pieza «${this.piezaClave}» · ${this.piezaFrameKey} — pintando sobre el fantasma`;
  }

  /** Quita el frame en edición de la pieza actual (el fantasma se conserva como referencia). */
  private quitarFramePieza(): void {
    const status = $<HTMLDivElement>('status');
    const pieza = this.piezas[this.piezaClave];
    if (this.modo !== 'pieza' || !pieza) {
      status.textContent = 'no hay pieza en edición: «Pintar sobre el frame abierto» primero';
      return;
    }
    pieza.frames = pieza.frames.filter((f) => f.frameKey !== this.piezaFrameKey);
    this.lienzo.cargar(new Uint8ClampedArray(32 * 32 * 4));
    this.refrescar();
    status.textContent = `frame ${this.piezaFrameKey} quitado de «${this.piezaClave}»`;
  }

  /** Miniaturas de los frames capturados de la pieza en edición. */
  private refrescarListaPiezas(): void {
    const cont = $<HTMLDivElement>('listaPiezasFrames');
    if (!cont) return;
    cont.innerHTML = '';
    const pieza = this.piezas[this.piezaClave];
    if (!pieza) return;
    for (const f of pieza.frames) {
      const mini = document.createElement('canvas');
      mini.className = 'mini';
      mini.width = 32;
      mini.height = 32;
      mini.title = f.frameKey;
      if (this.modo === 'pieza' && f.frameKey === this.piezaFrameKey) mini.classList.add('activo');
      const ctx = mini.getContext('2d');
      if (ctx) ctx.drawImage(canvasDeDatos(new Uint8ClampedArray(f.datos), 32, 32), 0, 0);
      mini.addEventListener('click', () => this.saltarAFramePieza(f.frameKey));
      cont.appendChild(mini);
    }
  }

  /** Salta a editar un frame capturado (misma hoja y clase; si no, avisa). */
  private saltarAFramePieza(frameKey: string): void {
    const partes = frameKey.split('_');
    if (partes.length < 4) return;
    const clase = partes[0];
    const estado = partes[2];
    const indice = Number(partes[3]);
    if (clase !== this.hojaClase) {
      $<HTMLDivElement>('status').textContent = `abre la clase ${clase} en la hoja para editar ${frameKey}`;
      return;
    }
    const idx = this.hojaFrames.findIndex((f) => f.estado === estado && f.indice === indice);
    if (idx < 0) {
      $<HTMLDivElement>('status').textContent = `frame ${frameKey} no está en la hoja abierta`;
      return;
    }
    this.elegirFrameHoja(idx);
    this.entrarModoPieza();
  }

  /** Exporta atlas `pieces_v2.png` + `piezas_v2.json` (contrato validado antes de descargar). */
  private exportarPiezas(): void {
    const out = $<HTMLDivElement>('piezaOut');
    const conFrames = Object.entries(this.piezas).filter(([, p]) => p.frames.length > 0);
    if (conFrames.length === 0) {
      out.style.color = '#ff6b6b';
      out.textContent = 'nada que exportar: captura frames en modo pieza primero';
      return;
    }
    const entrada: PiezasEntrada = {};
    for (const [clave, pieza] of conFrames) {
      entrada[clave] = {
        ranura: pieza.ranura,
        generos: pieza.generos,
        frames: pieza.frames.map((f) => ({ frameKey: f.frameKey, datos: f.datos })),
      };
    }

    let plan: ReturnType<typeof planificarAtlasPiezas>;
    try {
      plan = planificarAtlasPiezas(entrada);
    } catch (e) {
      out.style.color = '#ff6b6b';
      out.textContent = `✘ ${(e as Error).message}`;
      return;
    }

    const off = document.createElement('canvas');
    off.width = plan.dimensiones.w;
    off.height = plan.dimensiones.h;
    const octx = off.getContext('2d');
    if (!octx) return;
    const tonos: Record<string, string[]> = {};
    for (const fila of plan.filas) {
      octx.drawImage(canvasDeDatos(new Uint8ClampedArray(fila.datos), 32, 32), fila.rect.x, fila.rect.y);
      tonos[`${fila.clave}|${fila.frameKey}`] = tonosDeDatos(fila.datos);
    }

    const errores = validarContratoPiezas(plan.doc, plan.dimensiones, {
      frameKeys: frameKeysConocidos(this.mapeoAjustado),
      tonos,
    });
    // Gancho de inspección (smoke y depuración): lo último que intentó exportar el editor.
    (window as unknown as { __piezasV2Ultimo?: unknown }).__piezasV2Ultimo = {
      doc: plan.doc,
      errores,
      filas: plan.filas.length,
      dimensiones: plan.dimensiones,
    };

    if (errores.length > 0) {
      out.style.color = '#ff6b6b';
      out.textContent = `✘ contrato inválido (${errores.length}): ${errores[0]}`;
      return;
    }

    off.toBlob((b) => { if (b) descargar(b, 'pieces_v2.png'); });
    descargar(new Blob([JSON.stringify(plan.doc, null, 1)], { type: 'application/json' }), 'piezas_v2.json');
    out.style.color = '#0f0';
    out.textContent = `✓ ${plan.filas.length} frames · ${Object.keys(plan.doc.variantes).length} variantes · atlas ${plan.dimensiones.w}×${plan.dimensiones.h} — piezas_v2.png + piezas_v2.json`;
  }

  private importar(file: File | null): void {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = 32;
        off.height = 32;
        const octx = off.getContext('2d');
        if (!octx) return;
        octx.drawImage(img, 0, 0, 32, 32);
        this.modo = 'libre';
        const datos = octx.getImageData(0, 0, 32, 32).data;
        this.frames.push({ estado: 'importado', indice: this.frames.length, activa: 0, capas: [{ nombre: 'base', visible: true, datos: Array.from(datos) }] });
        this.corriente = this.frames.length - 1;
        this.lienzo.cargar(datos);
        this.seleccion = null;
        this.refrescar();
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  }
}

new Artista();