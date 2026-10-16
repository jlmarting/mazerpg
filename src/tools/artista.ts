import { Lienzo, paletaProyecto, planificarHoja, fragmentoMapeo, ESTADOS_CANONICOS, type IdFrame } from './artistaNucleo';

/**
 * Artista — editor pixelart v0 (ronda 20261016a): pintar frames 32×32 y
 * exportar PNG + fragmento de mapeo compatible con `sprites.json`.
 * Shell DOM fino sobre el núcleo puro `artistaNucleo` (patrón Structor).
 */

type Herramienta = 'lapiz' | 'borrador' | 'cuentagotas';

interface FrameGuardado extends IdFrame {
  datos: number[];
}

interface Sesiones {
  frames: FrameGuardado[];
  corriente: number;
  clase: string;
  genero: string;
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

class Artista {
  private readonly lienzo = new Lienzo();
  private frames: (IdFrame & { datos: Uint8ClampedArray })[] = [];
  private corriente = 0;
  private herramienta: Herramienta = 'lapiz';
  private simetria = false;
  private onion = false;
  private tono: string | null = null;
  private clase = 'explorador';
  private genero = 'm';

  private readonly canvas = $<HTMLCanvasElement>('editorCanvas');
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
        const s = JSON.parse(crudo) as Sesiones;
        this.frames = (s.frames ?? []).map((f) => ({ estado: f.estado, indice: f.indice, datos: new Uint8ClampedArray(f.datos) }));
        this.corriente = Math.min(Math.max(s.corriente ?? 0, 0), Math.max(this.frames.length - 1, 0));
        this.clase = s.clase ?? this.clase;
        this.genero = s.genero ?? this.genero;
      }
    } catch (e) {
      console.warn('Artista: sesión guardada ilegible, arranco vacío', e);
      this.frames = [];
    }
    if (this.frames.length === 0) this.frames.push({ estado: 'idle', indice: 0, datos: new Uint8ClampedArray(32 * 32 * 4) });
  }

  private construirPaleta(): void {
    const contenedor = $<HTMLDivElement>('paleta');
    const tonoActual = this.tono ?? TONO_INICIAL;
    for (const tono of paletaProyecto()) {
      const sw = document.createElement('div');
      sw.className = 'swatch';
      sw.style.background = tono;
      sw.title = tono;
      sw.dataset.tono = tono;
      if (tono === tonoActual) sw.classList.add('activo');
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
    const contenedor = $<HTMLDivElement>('paleta');
    const fila = document.createElement('div');
    fila.className = 'fila';
    for (const clase of CLASES) {
      const b = document.createElement('button');
      b.textContent = clase;
      if (clase === this.clase) b.classList.add('activo');
      b.addEventListener('click', () => {
        this.clase = clase;
        fila.querySelectorAll('button').forEach((x) => x.classList.remove('activo'));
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
    $('chkSimetria').addEventListener('change', (e) => { this.simetria = (e.target as HTMLInputElement).checked; });
    $('chkOnion').addEventListener('change', (e) => { this.onion = (e.target as HTMLInputElement).checked; this.refrescar(); });
    $('btnDeshacer').addEventListener('click', () => { this.lienzo.deshacer(); this.volcarAlFrame(); this.refrescar(); });
    $('btnRehacer').addEventListener('click', () => { this.lienzo.rehacer(); this.volcarAlFrame(); this.refrescar(); });
    $('btnLimpiar').addEventListener('click', () => {
      this.lienzo.cargar(new Uint8ClampedArray(32 * 32 * 4));
      this.volcarAlFrame();
      this.refrescar();
    });
    $('btnAddFrame').addEventListener('click', () => this.addFrame());
    $('btnDuplicar').addEventListener('click', () => this.duplicarFrame());
    $('btnEliminar').addEventListener('click', () => this.eliminarFrame());
    $('btnExportFrame').addEventListener('click', () => this.exportarFrame());
    $('btnExportHoja').addEventListener('click', () => this.exportarHoja());
    $('btnNuevo').addEventListener('click', () => {
      if (!window.confirm('Descartar todo y empezar de cero?')) return;
      this.frames = [{ estado: 'idle', indice: 0, datos: new Uint8ClampedArray(32 * 32 * 4) }];
      this.corriente = 0;
      this.elegirFrame(0);
    });
    $('#fileImport').addEventListener('change', (e) => this.importar((e.target as HTMLInputElement).files?.[0] ?? null));
    $<HTMLSelectElement>('selGenero').addEventListener('change', (e) => {
      this.genero = (e.target as HTMLSelectElement).value;
      this.guardarDiferido();
    });

    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.pintando = true;
      this.aplicar(e);
    });
    c.addEventListener('pointermove', (e) => this.seguir(e));
    window.addEventListener('pointerup', () => { this.pintando = false; });
  }

  private elegirHerramienta(h: Herramienta): void {
    this.herramienta = h;
    for (const [id, tool] of [['btnLapiz', 'lapiz'], ['btnBorrador', 'borrador'], ['btnCuentagotas', 'cuentagotas']] as const) {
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

  private aplicar(e: PointerEvent): void {
    const celda = this.celdaDe(e);
    if (!celda) return;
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
    this.volcarAlFrame();
    this.refrescarDibujo();
    this.guardarDiferido();
  }

  private seguir(e: PointerEvent | MouseEvent): void {
    const celda = this.celdaDe(e);
    const status = $<HTMLDivElement>('status');
    if (!celda) { status.textContent = '—'; return; }
    const hex = this.lienzo.cuentagotas(celda.x, celda.y);
    status.textContent = `(${celda.x}, ${celda.y}) ${hex ?? 'transparente'}`;
    if (this.pintando) this.aplicar(e as PointerEvent);
  }

  private volcarAlFrame(): void {
    if (!this.frames[this.corriente]) return;
    this.frames[this.corriente].datos = this.lienzo.clonar();
  }

  private elegirFrame(i: number): void {
    this.corriente = i;
    this.lienzo.cargar(this.frames[i].datos);
    this.lienzo.vaciarHistorial();
    this.refrescar();
  }

  private addFrame(): void {
    const estado = $<HTMLSelectElement>('selEstado').value;
    const max = this.frames.filter((f) => f.estado === estado).reduce((m, f) => Math.max(m, f.indice), -1);
    this.frames.push({ estado, indice: max + 1, datos: new Uint8ClampedArray(32 * 32 * 4) });
    this.guardarDiferido();
    this.refrescar();
  }

  private duplicarFrame(): void {
    const f = this.frames[this.corriente];
    if (!f) return;
    this.frames.push({ estado: f.estado, indice: f.indice + 1, datos: new Uint8ClampedArray(f.datos) });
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
      const f = this.frames[this.corriente];
      const idx = this.frames.findIndex((x) => x.estado === f.estado && x.indice === f.indice - 1);
      if (idx >= 0) {
        octx.putImageData(new ImageData(new Uint8ClampedArray(this.frames[idx].datos), 32, 32), 0, 0);
        ctx.globalAlpha = 0.25;
        ctx.drawImage(off, 0, 0, this.canvas.width, this.canvas.height);
        ctx.globalAlpha = 1;
      }
    }
    octx.clearRect(0, 0, 32, 32);
    octx.putImageData(new ImageData(new Uint8ClampedArray(this.lienzo.clonar()), 32, 32), 0, 0);
    this.canvas.style.imageRendering = 'pixelated';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, this.canvas.width, this.canvas.height);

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
      if (idx === this.corriente) mini.classList.add('activo');
      mini.title = `${f.estado}_${f.indice}`;
      mini.addEventListener('click', () => this.elegirFrame(idx));
      const ctx = mini.getContext('2d');
      if (ctx) {
        const off = document.createElement('canvas');
        off.width = 32;
        off.height = 32;
        off.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(f.datos), 32, 32), 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0);
      }
      cont.appendChild(mini);
    }
  }

  private refrescar(): void {
    $<HTMLSelectElement>('selGenero').value = this.genero;
    this.refrescarDibujo();
    this.refrescarListaFrames();
    this.guardarDiferido();
  }

  private guardarDiferido(): void {
    window.clearTimeout(this.timerGuardar);
    this.timerGuardar = window.setTimeout(() => {
      try {
        const s: Sesiones = {
          frames: this.frames.map((f) => ({ estado: f.estado, indice: f.indice, datos: Array.from(f.datos) })),
          corriente: this.corriente,
          clase: this.clase,
          genero: this.genero,
        };
        localStorage.setItem(CLAVE_ALMACEN, JSON.stringify(s));
      } catch (e) {
        console.warn('Artista: no se pudo autosaveguardar', e);
      }
    }, 500);
  }

  private async exportarFrame(): Promise<void> {
    const f = this.frames[this.corriente];
    if (!f) return;
    const blob = await this.pngBlob(f.datos);
    if (!blob) return;
    descargar(blob, `frame_${this.clase}_${this.genero}_${f.estado}_${f.indice}.png`);
  }

  private exportarHoja(): void {
    const ids = this.frames.map((f) => ({ estado: f.estado, indice: f.indice }));
    const plan = planificarHoja(ids);
    const ancho = Math.max(plan.ancho, 32);
    const alto = Math.max(plan.alto, 32);
    const off = document.createElement('canvas');
    off.width = ancho;
    off.height = alto;
    const octx = off.getContext('2d');
    if (!octx) return;
    for (const fila of plan.filas) {
      fila.celdas.forEach((celda, i) => {
        const f = this.frames.find((x) => x.estado === fila.estado && x.indice === i);
        if (!f) return;
        const tmp = document.createElement('canvas');
        tmp.width = 32;
        tmp.height = 32;
        tmp.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(f.datos), 32, 32), 0, 0);
        octx.drawImage(tmp, celda.x, celda.y);
      });
    }
    const categoria = this.genero === 'f' ? 'jugadoras' : 'jugadores';
    const frag = { [categoria]: { [this.clase]: fragmentoMapeo(plan, { imagen: $<HTMLSelectElement>('selGenero').selectedOptions[0].text }) } };
    $<HTMLPreElement>('mapeoOut').textContent = JSON.stringify(frag, null, 1);
    off.toBlob((b) => { if (b) descargar(b, `hoja_${this.clase}_${this.genero}_v2.png`); });
    const blobJson = new Blob([JSON.stringify(frag, null, 1)], { type: 'application/json' });
    descargar(blobJson, `mapeo_${this.clase}_${this.genero}_v2.json`);
  }

  private async pngBlob(datos: Uint8ClampedArray): Promise<Blob | null> {
    const off = document.createElement('canvas');
    off.width = 32;
    off.height = 32;
    const octx = off.getContext('2d');
    if (!octx) return null;
    octx.putImageData(new ImageData(new Uint8ClampedArray(datos), 32, 32), 0, 0);
    return await new Promise<Blob | null>((ok) => off.toBlob(ok, 'image/png'));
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
        this.lienzo.cargar(octx.getImageData(0, 0, 32, 32).data);
        this.volcarAlFrame();
        this.refrescarDibujo();
        this.guardarDiferido();
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  }
}

new Artista();