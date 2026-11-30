/**
 * Editor in-game de avatar (overlay DOM sobre canvas 2D).
 *
 * Pinta encima del frame base de la clase; no sustituye al editor de autoría.
 * Toda la lógica de edición vive en `core/editorAvatar`; esta clase solo
 * construye la UI y traduce punteros a píxeles.
 */

import type { AparienciaAvatar } from '../core/avatarTintes';
import type { SpriteAvatar } from '../core/avatarSprite';
import { ANCHO_SPRITE, MAX_BYTES_SPRITE } from '../core/avatarSprite';
import { PALETA_AVATAR } from '../config/paletaAvatar';
import { SpriteConfig } from '../core/SpriteConfig';
import type { SpriteManager } from '../core/SpriteManager';
import type { AvatarCompositor } from '../core/AvatarCompositor';
import {
  crearEstado,
  cambiarFrame,
  pintar,
  indiceEn,
  deshacer,
  rehacer,
  propagar,
  resetFrame,
  resetEstado,
  resetTodo,
  aSprite,
  bytesEditor,
  superaLimite,
  estadoDeFrame,
  type EditorAvatarState,
} from '../core/editorAvatar';

export interface EditorAvatarOpciones {
  clase: string;
  genero: 'm' | 'f';
  apariencia: AparienciaAvatar;
  spriteManager: SpriteManager;
  compositor: AvatarCompositor;
  alGuardar: (sprite: SpriteAvatar | undefined) => void;
  alCerrar?: () => void;
}

type Herramienta = 'lapiz' | 'borrador' | 'cuentagotas';

const ESCALA = 16; // 32 px × 16 = 512 px de lienzo

function framesDeClase(clase: string, genero: 'm' | 'f'): string[] {
  const estados = (SpriteConfig.mapeo as any)?.jugadores?.[clase] ?? {};
  const claves: string[] = [];
  for (const [estado, info] of Object.entries(estados)) {
    const n = (info as any)?.puntos?.length ?? 1;
    for (let i = 0; i < n; i++) claves.push(`${clase}_${genero}_${estado}_${i}`);
  }
  return claves.length > 0 ? claves : [`${clase}_${genero}_idle_0`];
}

export class EditorAvatar {
  private readonly opciones: EditorAvatarOpciones;
  private estado: EditorAvatarState;
  private herramienta: Herramienta = 'lapiz';
  private color = 3;
  private simetria = false;
  private root: HTMLDivElement | null = null;
  private lienzo: HTMLCanvasElement | null = null;
  private preview: HTMLCanvasElement | null = null;
  private peso: HTMLElement | null = null;
  private aviso: HTMLElement | null = null;
  private intervaloPreview: number | null = null;
  private pintando = false;

  constructor(opciones: EditorAvatarOpciones) {
    this.opciones = opciones;
    this.estado = crearEstado(
      opciones.clase,
      opciones.genero,
      framesDeClase(opciones.clase, opciones.genero),
      opciones.apariencia.sprite,
    );
  }

  abrir(): void {
    if (this.root) return;
    const root = document.createElement('div');
    root.className = 'editor-avatar-overlay';
    root.innerHTML = `
      <div class="editor-avatar-panel" role="dialog" aria-modal="true" aria-label="Editor de avatar">
        <header class="editor-avatar-head">
          <h2>EDITOR DE AVATAR</h2>
          <button type="button" class="editor-avatar-close" data-accion="cerrar" aria-label="Cerrar">×</button>
        </header>
        <div class="editor-avatar-body">
          <div class="editor-avatar-canvas-col">
            <canvas class="editor-avatar-canvas" width="${ANCHO_SPRITE * ESCALA}" height="${ANCHO_SPRITE * ESCALA}"></canvas>
            <div class="editor-avatar-preview-row">
              <canvas class="editor-avatar-preview" width="64" height="64" aria-label="Previsión animada"></canvas>
              <div class="editor-avatar-meta">
                <span class="editor-avatar-peso"></span>
                <span class="editor-avatar-aviso" role="status"></span>
              </div>
            </div>
          </div>
          <div class="editor-avatar-side">
            <div class="editor-avatar-bloque">
              <span class="editor-avatar-label">ESTADO</span>
              <div class="editor-avatar-estados"></div>
            </div>
            <div class="editor-avatar-bloque">
              <span class="editor-avatar-label">FRAME</span>
              <div class="editor-avatar-frames"></div>
            </div>
            <div class="editor-avatar-bloque">
              <span class="editor-avatar-label">HERRAMIENTAS</span>
              <div class="editor-avatar-tools">
                <button type="button" data-tool="lapiz" class="selected">LÁPIZ</button>
                <button type="button" data-tool="borrador">BORRADOR</button>
                <button type="button" data-tool="cuentagotas">CUENTAGOTAS</button>
                <button type="button" data-accion="simetria">SIMETRÍA: OFF</button>
                <button type="button" data-accion="deshacer">DESHACER</button>
                <button type="button" data-accion="rehacer">REHACER</button>
              </div>
            </div>
            <div class="editor-avatar-bloque">
              <span class="editor-avatar-label">PALETA</span>
              <div class="editor-avatar-paleta"></div>
            </div>
            <div class="editor-avatar-bloque">
              <span class="editor-avatar-label">COPIAR Y RESET</span>
              <div class="editor-avatar-tools">
                <button type="button" data-accion="copiar-estado">COPIAR AL ESTADO</button>
                <button type="button" data-accion="copiar-todos">COPIAR A TODOS</button>
                <button type="button" data-accion="reset-frame">RESET FRAME</button>
                <button type="button" data-accion="reset-estado">RESET ESTADO</button>
                <button type="button" data-accion="reset-todo">RESET TODO</button>
              </div>
            </div>
            <div class="editor-avatar-footer">
              <button type="button" class="editor-avatar-btn" data-accion="cancelar">CANCELAR</button>
              <button type="button" class="editor-avatar-btn primary" data-accion="guardar">GUARDAR SPRITE</button>
            </div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(root);
    this.root = root;
    this.lienzo = root.querySelector('.editor-avatar-canvas') as HTMLCanvasElement;
    this.preview = root.querySelector('.editor-avatar-preview') as HTMLCanvasElement;
    this.peso = root.querySelector('.editor-avatar-peso') as HTMLElement;
    this.aviso = root.querySelector('.editor-avatar-aviso') as HTMLElement;
    this.montarEventos();
    this.renderPaleta();
    this.renderEstados();
    this.renderFrames();
    this.render();
    this.intervaloPreview = window.setInterval(() => this.renderPreview(), 140);
  }

  cerrar(): void {
    if (this.intervaloPreview !== null) window.clearInterval(this.intervaloPreview);
    this.intervaloPreview = null;
    this.root?.remove();
    this.root = null;
    this.opciones.alCerrar?.();
  }

  private montarEventos(): void {
    const root = this.root;
    if (!root) return;
    root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-tool],[data-accion],[data-estado],[data-frame],[data-idx]') as HTMLElement | null;
      if (!el) return;
      if (el.dataset.estado) { this.seleccionarEstado(el.dataset.estado); return; }
      if (el.dataset.frame) { this.estado = cambiarFrame(this.estado, el.dataset.frame); this.render(); return; }
      if (el.dataset.idx) { this.color = Number(el.dataset.idx); this.renderPaleta(); return; }
      if (el.dataset.tool) { this.herramienta = el.dataset.tool as Herramienta; this.marcarHerramienta(); return; }
      this.accion(el.dataset.accion ?? '');
    });
    const lienzo = this.lienzo;
    if (!lienzo) return;
    lienzo.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { lienzo.setPointerCapture?.(e.pointerId); } catch { /* puntero sintético (smoke) */ }
      this.pintando = true;
      this.pintarEn(e);
    });
    lienzo.addEventListener('pointermove', (e) => {
      if (this.pintando) this.pintarEn(e);
    });
    lienzo.addEventListener('pointerup', () => { this.pintando = false; });
    lienzo.addEventListener('pointercancel', () => { this.pintando = false; });
    lienzo.addEventListener('pointerleave', () => { this.pintando = false; });
  }

  private accion(accion: string): void {
    switch (accion) {
      case 'cerrar':
      case 'cancelar':
        this.cerrar();
        return;
      case 'simetria':
        this.simetria = !this.simetria;
        this.marcarHerramienta();
        return;
      case 'deshacer':
        this.estado = deshacer(this.estado);
        this.render();
        return;
      case 'rehacer':
        this.estado = rehacer(this.estado);
        this.render();
        return;
      case 'copiar-estado':
        this.estado = propagar(this.estado, 'estado');
        this.render();
        return;
      case 'copiar-todos':
        this.estado = propagar(this.estado, 'todos');
        this.render();
        return;
      case 'reset-frame':
        this.estado = resetFrame(this.estado);
        this.render();
        return;
      case 'reset-estado':
        this.estado = resetEstado(this.estado);
        this.render();
        return;
      case 'reset-todo':
        this.estado = resetTodo(this.estado);
        this.render();
        return;
      case 'guardar':
        this.guardar();
        return;
    }
  }

  private guardar(): void {
    if (superaLimite(this.estado)) {
      this.mostrarAviso('El sprite supera 16 KB: quita píxeles o resetea un estado.');
      return;
    }
    const sprite = aSprite(this.estado);
    this.opciones.alGuardar(sprite ?? undefined);
    this.cerrar();
  }

  private seleccionarEstado(estado: string): void {
    const clave = Object.keys(this.estado.frames).find((k) => estadoDeFrame(k) === estado);
    if (clave) {
      this.estado = cambiarFrame(this.estado, clave);
      this.render();
    }
  }

  private pintarEn(e: PointerEvent): void {
    const lienzo = this.lienzo;
    if (!lienzo) return;
    const rect = lienzo.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * ANCHO_SPRITE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * ANCHO_SPRITE);
    if (this.herramienta === 'cuentagotas') {
      const idx = indiceEn(this.estado, x, y);
      if (idx !== null && idx > 0) { this.color = idx; this.renderPaleta(); }
      return;
    }
    const indice = this.herramienta === 'borrador' ? 0 : this.color;
    this.estado = pintar(this.estado, x, y, indice, this.simetria);
    this.render();
  }

  private marcarHerramienta(): void {
    if (!this.root) return;
    this.root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('selected', (b as HTMLElement).dataset.tool === this.herramienta));
    const sim = this.root.querySelector('[data-accion="simetria"]');
    if (sim) sim.textContent = `SIMETRÍA: ${this.simetria ? 'ON' : 'OFF'}`;
  }

  private renderPaleta(): void {
    if (!this.root) return;
    const cont = this.root.querySelector('.editor-avatar-paleta');
    if (!cont) return;
    cont.innerHTML = '';
    for (let i = 1; i < PALETA_AVATAR.length; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'editor-avatar-swatch' + (i === this.color ? ' selected' : '');
      b.style.background = PALETA_AVATAR[i];
      b.dataset.idx = String(i);
      b.title = `Color ${i}`;
      cont.appendChild(b);
    }
  }

  private renderEstados(): void {
    if (!this.root) return;
    const cont = this.root.querySelector('.editor-avatar-estados');
    if (!cont) return;
    cont.innerHTML = '';
    const estados = Array.from(new Set(Object.keys(this.estado.frames).map(estadoDeFrame)));
    for (const estado of estados) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.estado = estado;
      b.textContent = estado.toUpperCase();
      b.className = estadoDeFrame(this.estado.actual) === estado ? 'selected' : '';
      cont.appendChild(b);
    }
  }

  private renderFrames(): void {
    if (!this.root) return;
    const cont = this.root.querySelector('.editor-avatar-frames');
    if (!cont) return;
    cont.innerHTML = '';
    const estado = estadoDeFrame(this.estado.actual);
    const claves = Object.keys(this.estado.frames).filter((k) => estadoDeFrame(k) === estado);
    claves.forEach((clave, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.frame = clave;
      b.textContent = String(i);
      b.className = clave === this.estado.actual ? 'selected' : '';
      cont.appendChild(b);
    });
  }

  private render(): void {
    this.renderEstados();
    this.renderFrames();
    this.marcarHerramienta();
    this.dibujarLienzo();
    this.renderPreview();
    this.renderPeso();
  }

  private renderPeso(): void {
    if (!this.peso) return;
    const bytes = bytesEditor(this.estado);
    this.peso.textContent = `${bytes} / ${MAX_BYTES_SPRITE} B`;
    this.peso.classList.toggle('excedido', bytes > MAX_BYTES_SPRITE);
  }

  private mostrarAviso(texto: string): void {
    if (!this.aviso) return;
    this.aviso.textContent = texto;
    window.setTimeout(() => { if (this.aviso) this.aviso.textContent = ''; }, 4000);
  }

  private lienzo32(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
    const canvas = document.createElement('canvas');
    canvas.width = ANCHO_SPRITE;
    canvas.height = ANCHO_SPRITE;
    return { canvas, ctx: canvas.getContext('2d') };
  }

  private nombreBase(frameKey: string): { nombre: string; estado: string } {
    const partes = frameKey.split('_');
    const estado = partes[2] ?? 'idle';
    const idx = partes[3] ?? '0';
    const pref = this.opciones.genero === 'f' ? 'player_f' : 'player';
    const base = `${pref}_${this.opciones.clase}_${estado}`;
    const nombre = this.opciones.spriteManager.obtenerSprite(base) ? base : `${base}_${idx}`;
    return { nombre, estado };
  }

  private dibujarBase(ctx: CanvasRenderingContext2D, frameKey: string): void {
    ctx.clearRect(0, 0, ANCHO_SPRITE, ANCHO_SPRITE);
    const { nombre, estado } = this.nombreBase(frameKey);
    const aparienciaBase: AparienciaAvatar = {
      formato: 1,
      zonas: { ...this.opciones.apariencia.zonas },
      genero: this.opciones.genero,
      piezas: { ...this.opciones.apariencia.piezas },
    };
    const clave = this.opciones.compositor.obtenerVariante(nombre, this.opciones.clase, estado, aparienciaBase) || nombre;
    const info = this.opciones.spriteManager.obtenerSprite(clave);
    if (!info) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(info.image, info.sx, info.sy, info.sw, info.sh, 0, 0, ANCHO_SPRITE, ANCHO_SPRITE);
  }

  private dibujarOverlay(ctx: CanvasRenderingContext2D): void {
    const pixeles = this.estado.frames[this.estado.actual];
    if (!pixeles) return;
    const img = ctx.createImageData(ANCHO_SPRITE, ANCHO_SPRITE);
    for (let i = 0; i < pixeles.length; i++) {
      const idx = pixeles[i];
      if (idx === 0) continue;
      const hex = PALETA_AVATAR[idx];
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      const k = i * 4;
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  private dibujarLienzo(): void {
    if (!this.lienzo) return;
    const ctx = this.lienzo.getContext('2d');
    if (!ctx) return;
    const { canvas: base, ctx: bctx } = this.lienzo32();
    const { canvas: over, ctx: octx } = this.lienzo32();
    if (!bctx || !octx) return;
    this.dibujarBase(bctx, this.estado.actual);
    this.dibujarOverlay(octx);
    bctx.drawImage(over, 0, 0);
    ctx.clearRect(0, 0, this.lienzo.width, this.lienzo.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0, this.lienzo.width, this.lienzo.height);
  }

  private renderPreview(): void {
    if (!this.preview) return;
    const ctx = this.preview.getContext('2d');
    if (!ctx) return;
    const estado = estadoDeFrame(this.estado.actual);
    const claves = Object.keys(this.estado.frames).filter((k) => estadoDeFrame(k) === estado);
    const idx = claves.indexOf(this.estado.actual);
    const clave = claves[(idx + 1) % claves.length] ?? this.estado.actual;
    const { canvas: base, ctx: bctx } = this.lienzo32();
    const { canvas: over, ctx: octx } = this.lienzo32();
    if (!bctx || !octx) return;
    this.dibujarBase(bctx, clave);
    const actual = this.estado.actual;
    this.estado = { ...this.estado, actual: clave };
    this.dibujarOverlay(octx);
    this.estado = { ...this.estado, actual };
    bctx.drawImage(over, 0, 0);
    ctx.clearRect(0, 0, 64, 64);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0, 64, 64);
  }
}
