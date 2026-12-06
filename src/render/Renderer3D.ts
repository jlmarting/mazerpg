/**
 * Renderer 3D cenital (three.js) del mundo de mazerpg.
 *
 * Sustituye la capa de presentación sin tocar el dominio: el suelo reutiliza
 * el cache 2D del nodo como textura, los muros se extruyen del bitmask de
 * celdas, las entidades son billboards con los sprites actuales y el HUD se
 * delega en una instancia del renderer 2D atada a un canvas superpuesto.
 */
import * as THREE from 'three';
import { Renderer, type NodoRenderEntry } from '../core/Renderer';
import { aparienciaEfectiva } from '../core/avatarTintes';
import type { RenderBackend, DropsSuelo } from './RenderBackend';
import type { NivelNodo } from '../world/streaming';
import type { Ambiente } from '../world/ambiente';
import { ambienteDeNodo } from '../world/ambiente';
import type { CameraOffset, GameConfig, IEntidadRPG } from '../types';
import type { Celda } from '../world/Celda';
import { celdaAPosicion, centroDeVista, posicionCamara } from './camara3d';
import { crearTexturaNodo, texelAjustado, texelPorCelda } from './suelo3d';
import { esEntidadVisible, resolverClaveSprite, esFantasmaEntidad } from './entidadVisual';
import { construirMuros, type MallaMuros } from './escenaNodo';
import {
  NIEBLA_DEFECTO,
  guardarAjustesNiebla,
  leerAjustesNiebla,
  normalizarAjustesNiebla,
  opacidadNiebla3D,
  type AjustesNiebla,
} from './niebla';

const FOV = 45;
const INTERVALO_NIEBLA_MS = 300;
const ALTURA_MURO = 0.85;

interface Nodo3D {
  grupo: THREE.Group;
  nivel: NivelNodo;
  transform: { df: number; dc: number };
  filas: number;
  columnas: number;
  celdas: Celda[][];
  ambiente: Ambiente;
  suelo: THREE.Mesh | null;
  muros: THREE.Mesh | null;
  niebla: THREE.Mesh | null;
  texturaSuelo: THREE.CanvasTexture | null;
  nieblaCanvas: HTMLCanvasElement | null;
  texturaNiebla: THREE.CanvasTexture | null;
  malla: MallaMuros | null;
  coloresBase: Float32Array | null;
  valido: boolean;
}

interface Entidad3D {
  sprite: THREE.Sprite;
  sombra: THREE.Mesh;
}

interface Efecto3D {
  objeto: THREE.Object3D;
}

export class Renderer3D implements RenderBackend {
  readonly modo = '3d' as const;
  private canvas: HTMLCanvasElement;
  private hudCanvas: HTMLCanvasElement;
  private webgl: THREE.WebGLRenderer;
  private escena: THREE.Scene;
  private camara: THREE.PerspectiveCamera;

  private hud: Renderer;

  spriteManager: Renderer['spriteManager'];
  avatarCompositor: Renderer['avatarCompositor'];

  entidadLocal: IEntidadRPG | null = null;

  /** Ajustes del modelo de niebla (mapa mental + bordes suaves). */
  private ajustesNiebla: AjustesNiebla = { ...NIEBLA_DEFECTO };

  private ambiente: Ambiente = 'dungeon';
  private offsetMundo: CameraOffset = { colOffset: 0, filaOffset: 0 };
  private niveles: ReadonlyMap<string, NivelNodo> = new Map();
  private persistenciaNiebla: number | undefined;

  private nodos = new Map<string, Nodo3D>();
  private texturasEntidad = new Map<string, THREE.Texture>();
  private materialesEntidad = new Map<string, THREE.SpriteMaterial>();

  private entidades = new Map<IEntidadRPG, Entidad3D>();
  private entidadesVistas = new Set<IEntidadRPG>();

  private efectos = new Map<object, Efecto3D>();
  private efectosVistos = new Set<object>();

  private texturaPiedra: THREE.CanvasTexture | null = null;
  private materialMurosBase: THREE.MeshLambertMaterial | null = null;

  private ultimaNieblaMs = 0;

  constructor(canvas: HTMLCanvasElement, hudCanvas: HTMLCanvasElement, hud?: Renderer) {
    this.canvas = canvas;
    this.hudCanvas = hudCanvas;
    // Marca el overlay como propio del 3D: `mostrarCanvasJuego` lo ignora en 2D.
    hudCanvas.dataset.render3d = '1';

    this.webgl = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.webgl.setPixelRatio(1);
    this.webgl.setClearColor(0x03050e, 1);

    this.escena = new THREE.Scene();
    this.escena.background = new THREE.Color(0x03050e);

    this.camara = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);

    const ambiental = new THREE.AmbientLight(0xffffff, 1.5);
    const direccional = new THREE.DirectionalLight(0xfff0d0, 1.3);
    direccional.position.set(-0.4, 1, 0.6);
    this.escena.add(ambiental, direccional);

    this.ajustesNiebla = leerAjustesNiebla(typeof localStorage !== 'undefined' ? localStorage : null);
    this.hud = hud ?? new Renderer(hudCanvas);
    this.spriteManager = this.hud.spriteManager;
    this.avatarCompositor = this.hud.avatarCompositor;
    this.redimensionar();
  }

  // --- Recursos compartidos con la UI -------------------------------------

  get mostrarAvataresCustom(): boolean {
    return this.hud.mostrarAvataresCustom;
  }

  set mostrarAvataresCustom(valor: boolean) {
    this.hud.mostrarAvataresCustom = valor;
  }

  get avataresOcultos(): Set<string> {
    return this.hud.avataresOcultos;
  }

  set avataresOcultos(valor: Set<string>) {
    this.hud.avataresOcultos = valor;
  }

  // --- Ciclo de vida ------------------------------------------------------

  limpiar(): void {
    const ctx = this.hud.getCtx();
    ctx.clearRect(0, 0, this.hudCanvas.width, this.hudCanvas.height);
    this.entidadesVistas.clear();
    this.efectosVistos.clear();
  }

  aplicarZoom(_config: GameConfig): void {
    /* la distancia de cámara se recalcula cada frame desde config.zoom */
  }

  finalizarZoom(): void {
    /* el zoom 3D vive en la cámara */
  }

  obtenerOffsetCamaraMundo(
    worldVisual: { fila: number; columna: number },
    config: GameConfig,
  ): CameraOffset {
    const { TAMANO_CELDA, ALTO_UI_TOP, ALTO_UI_BOTTOM } = config;
    const anchoMundo = this.canvas.width;
    const altoMundo = this.canvas.height - ALTO_UI_TOP - ALTO_UI_BOTTOM;
    return {
      colOffset: worldVisual.columna - anchoMundo / TAMANO_CELDA / 2 + 0.5,
      filaOffset: worldVisual.fila - altoMundo / TAMANO_CELDA / 2 + 0.5,
    };
  }

  setAmbiente(ambiente: Ambiente): void {
    if (ambiente === this.ambiente) return;
    this.ambiente = ambiente;
    for (const nodo of this.nodos.values()) nodo.valido = false;
  }

  setPortalesHousing(_ids: ReadonlySet<string>): void {
    /* v1: los portales de housing aún no tienen geometría propia */
  }

  setPortalesHousingInactivos(_ids: ReadonlySet<string>): void {
    /* v1 */
  }

  aplicarNiveles(
    niveles: ReadonlyMap<string, NivelNodo>,
    _nodos: ReadonlyArray<{ nodo: NodoRenderEntry['nodo']; transform: { df: number; dc: number } }>,
  ): void {
    this.niveles = niveles;
  }

  invalidarCacheLaberinto(): void {
    for (const nodo of this.nodos.values()) nodo.valido = false;
  }

  /** Ajusta el modelo de niebla en vivo (sliders de OPCIONES) y lo persiste. */
  ajustarNiebla(parcial: Partial<AjustesNiebla>): void {
    this.ajustesNiebla = normalizarAjustesNiebla({ ...this.ajustesNiebla, ...parcial });
    guardarAjustesNiebla(typeof localStorage !== 'undefined' ? localStorage : null, this.ajustesNiebla);
    const filtro = this.ajustesNiebla.suave ? THREE.LinearFilter : THREE.NearestFilter;
    for (const nodo of this.nodos.values()) {
      if (!nodo.texturaNiebla) continue;
      nodo.texturaNiebla.magFilter = filtro;
      nodo.texturaNiebla.minFilter = filtro;
      nodo.texturaNiebla.needsUpdate = true;
    }
    this.ultimaNieblaMs = 0;
  }

  redimensionar(): void {
    const ancho = this.canvas.width;
    const alto = this.canvas.height;
    this.webgl.setSize(ancho, alto, false);
    this.camara.aspect = ancho / Math.max(1, alto);
    this.camara.updateProjectionMatrix();

    this.hudCanvas.width = ancho;
    this.hudCanvas.height = alto;
    const rect = this.canvas.getBoundingClientRect();
    const estilo = window.getComputedStyle(this.canvas);
    const bordeX = parseFloat(estilo.borderLeftWidth) || 0;
    const bordeY = parseFloat(estilo.borderTopWidth) || 0;
    Object.assign(this.hudCanvas.style, {
      position: 'fixed',
      left: `${rect.left + bordeX}px`,
      top: `${rect.top + bordeY}px`,
      width: `${ancho}px`,
      height: `${alto}px`,
      display: this.canvas.style.display === 'none' ? 'none' : 'block',
    });
    this.hudCanvas.style.zIndex = '5';
  }

  // --- Mundo --------------------------------------------------------------

  dibujarMundo(
    nodos: ReadonlyArray<NodoRenderEntry>,
    offsetMundo: CameraOffset,
    config: GameConfig,
    _drops?: DropsSuelo[],
    _nodoActivoId?: string,
    persistenceOverride?: number,
  ): void {
    this.offsetMundo = offsetMundo;
    this.persistenciaNiebla = persistenceOverride;

    const presentes = new Set<string>();
    for (const entry of nodos) {
      presentes.add(entry.nodo.id);
      this.asegurarNodo(entry, config);
    }
    for (const id of [...this.nodos.keys()]) {
      if (!presentes.has(id)) this.liberarNodo(id);
    }

    this.actualizarCamara(config);
    this.actualizarNiebla(config);
  }

  private asegurarNodo(entry: NodoRenderEntry, config: GameConfig): void {
    const id = entry.nodo.id;
    const nivel = entry.nivel ?? this.niveles.get(id) ?? 'hot';
    const ambiente = ambienteDeNodo(
      { id, tipo: entry.nodo.tipo, gen: entry.nodo.gen ?? { nombre: '' } },
      this.ambiente,
    );
    const previo = this.nodos.get(id);

    const reutilizable =
      previo &&
      previo.valido &&
      previo.nivel === nivel &&
      previo.ambiente === ambiente &&
      previo.filas === entry.nodo.filas &&
      previo.columnas === entry.nodo.columnas;

    if (reutilizable) {
      previo!.transform = entry.transform;
      previo!.grupo.position.set(entry.transform.dc, 0, entry.transform.df);
      return;
    }

    if (previo) this.liberarNodo(id);

    const grupo = new THREE.Group();
    grupo.position.set(entry.transform.dc, 0, entry.transform.df);
    this.escena.add(grupo);

    const nodo: Nodo3D = {
      grupo,
      nivel,
      transform: entry.transform,
      filas: entry.nodo.filas,
      columnas: entry.nodo.columnas,
      celdas: entry.nodo.celdas,
      ambiente,
      suelo: null,
      muros: null,
      niebla: null,
      texturaSuelo: null,
      nieblaCanvas: null,
      texturaNiebla: null,
      malla: null,
      coloresBase: null,
      valido: true,
    };

    // Suelo: textura desde el cache 2D.
    const texelBase = texelPorCelda(ambiente);
    const texel = texelAjustado(entry.nodo.filas, entry.nodo.columnas, texelBase);
    const lienzo = crearTexturaNodo(entry.nodo, config, texel, ambiente, this.spriteManager);
    const textura = new THREE.CanvasTexture(lienzo);
    textura.magFilter = THREE.NearestFilter;
    textura.minFilter = THREE.NearestFilter;
    textura.generateMipmaps = false;
    textura.colorSpace = THREE.SRGBColorSpace;
    const suelo = new THREE.Mesh(
      new THREE.PlaneGeometry(entry.nodo.columnas, entry.nodo.filas),
      new THREE.MeshBasicMaterial({ map: textura }),
    );
    suelo.rotation.x = -Math.PI / 2;
    suelo.position.set(entry.nodo.columnas / 2, 0, entry.nodo.filas / 2);
    grupo.add(suelo);
    nodo.suelo = suelo;
    nodo.texturaSuelo = textura;

    // Muros solo en nodos calientes/activos (los lod son miniatura de suelo).
    if (nivel !== 'lod') {
      const malla = construirMuros(entry.nodo.celdas, entry.nodo.filas, entry.nodo.columnas, ALTURA_MURO);
      if (malla.cajas > 0) {
        const geometria = new THREE.BufferGeometry();
        geometria.setAttribute('position', new THREE.BufferAttribute(malla.posiciones, 3));
        geometria.setAttribute('normal', new THREE.BufferAttribute(malla.normales, 3));
        geometria.setAttribute('uv', new THREE.BufferAttribute(malla.uvs, 2));
        geometria.setAttribute('color', new THREE.BufferAttribute(malla.colores, 3));
        geometria.setIndex(new THREE.BufferAttribute(malla.indices, 1));
        geometria.computeBoundingSphere();
        const muros = new THREE.Mesh(geometria, this.materialDeMuros());
        grupo.add(muros);
        nodo.muros = muros;
        nodo.malla = malla;
        nodo.coloresBase = Float32Array.from(malla.colores);
      }

      // Niebla por celda: 1 px por celda, se sube solo cuando cambia.
      const lienzoNiebla = document.createElement('canvas');
      lienzoNiebla.width = entry.nodo.columnas;
      lienzoNiebla.height = entry.nodo.filas;
      const texturaNiebla = new THREE.CanvasTexture(lienzoNiebla);
      texturaNiebla.magFilter = this.ajustesNiebla.suave ? THREE.LinearFilter : THREE.NearestFilter;
      texturaNiebla.minFilter = this.ajustesNiebla.suave ? THREE.LinearFilter : THREE.NearestFilter;
      texturaNiebla.generateMipmaps = false;
      texturaNiebla.wrapS = THREE.ClampToEdgeWrapping;
      texturaNiebla.wrapT = THREE.ClampToEdgeWrapping;
      // Sin marcar sRGB, el gris casi negro de la niebla se interpreta como
      // lineal y sale azul claro al convertir a pantalla.
      texturaNiebla.colorSpace = THREE.SRGBColorSpace;
      const niebla = new THREE.Mesh(
        new THREE.PlaneGeometry(entry.nodo.columnas, entry.nodo.filas),
        new THREE.MeshBasicMaterial({
          map: texturaNiebla,
          transparent: true,
          depthWrite: false,
        }),
      );
      niebla.rotation.x = -Math.PI / 2;
      niebla.position.set(entry.nodo.columnas / 2, 0.03, entry.nodo.filas / 2);
      grupo.add(niebla);
      nodo.niebla = niebla;
      nodo.nieblaCanvas = lienzoNiebla;
      nodo.texturaNiebla = texturaNiebla;
    }

    this.nodos.set(id, nodo);
  }

  private materialDeMuros(): THREE.MeshLambertMaterial {
    if (!this.materialMurosBase) {
      this.materialMurosBase = new THREE.MeshLambertMaterial({
        map: this.texturaDePiedra(),
        vertexColors: true,
      });
    }
    return this.materialMurosBase;
  }

  private texturaDePiedra(): THREE.CanvasTexture {
    if (this.texturaPiedra) return this.texturaPiedra;
    const lienzo = document.createElement('canvas');
    lienzo.width = 32;
    lienzo.height = 32;
    const ctx = lienzo.getContext('2d')!;
    ctx.fillStyle = '#363c46';
    ctx.fillRect(0, 0, 32, 32);
    // Vetas deterministas: dos filas de sillares.
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, 0, 32, 2);
    ctx.fillRect(0, 15, 32, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, 13, 32, 2);
    ctx.fillRect(0, 30, 32, 2);
    for (let i = 0; i < 40; i++) {
      const x = (i * 37) % 32;
      const y = (i * 53) % 32;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, y, 1, 1);
    }
    const textura = new THREE.CanvasTexture(lienzo);
    textura.magFilter = THREE.NearestFilter;
    textura.minFilter = THREE.NearestFilter;
    textura.generateMipmaps = false;
    textura.wrapS = THREE.RepeatWrapping;
    textura.wrapT = THREE.RepeatWrapping;
    textura.colorSpace = THREE.SRGBColorSpace;
    this.texturaPiedra = textura;
    return textura;
  }

  private liberarNodo(id: string): void {
    const nodo = this.nodos.get(id);
    if (!nodo) return;
    this.escena.remove(nodo.grupo);
    nodo.suelo?.geometry.dispose();
    (nodo.suelo?.material as THREE.Material | undefined)?.dispose();
    nodo.texturaSuelo?.dispose();
    nodo.muros?.geometry.dispose();
    nodo.niebla?.geometry.dispose();
    (nodo.niebla?.material as THREE.Material | undefined)?.dispose();
    nodo.texturaNiebla?.dispose();
    this.nodos.delete(id);
  }

  private actualizarCamara(config: GameConfig): void {
    const centro = centroDeVista(
      this.offsetMundo,
      this.canvas.width,
      this.canvas.height,
      config.ALTO_UI_TOP,
      config.ALTO_UI_BOTTOM,
      config.TAMANO_CELDA,
    );
    const posicion = posicionCamara(centro, config.zoom);
    this.camara.position.set(posicion.x, posicion.y, posicion.z);
    this.camara.lookAt(centro.x, 0, centro.z);
  }

  private actualizarNiebla(config: GameConfig): void {
    const ahora = Date.now();
    // La penumbra evoluciona con el tiempo también si el jugador no se mueve:
    // hay que refrescar siempre (a 3–4 Hz basta y sobra para 80×80 celdas).
    if (ahora - this.ultimaNieblaMs < INTERVALO_NIEBLA_MS) return;
    this.ultimaNieblaMs = ahora;
    const fadeMs = this.persistenciaNiebla ?? config.TIEMPO_DESVANECIMIENTO_NIEBLA;

    for (const nodo of this.nodos.values()) {
      if (!nodo.nieblaCanvas || !nodo.texturaNiebla) continue;
      const ctx = nodo.nieblaCanvas.getContext('2d')!;
      const imagen = ctx.createImageData(nodo.columnas, nodo.filas);
      const datos = imagen.data;
      for (let f = 0; f < nodo.filas; f++) {
        const fila = nodo.celdas[f];
        if (!fila) continue;
        for (let c = 0; c < nodo.columnas; c++) {
          const celda = fila[c];
          if (!celda) continue;
          const opacidad = opacidadNiebla3D(celda, ahora, fadeMs, nodo.ambiente, this.ajustesNiebla);
          const i = (f * nodo.columnas + c) * 4;
          datos[i] = 3;
          datos[i + 1] = 5;
          datos[i + 2] = 14;
          datos[i + 3] = Math.round(opacidad * 255);
        }
      }
      ctx.putImageData(imagen, 0, 0);
      nodo.texturaNiebla.needsUpdate = true;

      // Los muros de las celdas ocultas se oscurecen (color por vértice).
      const malla = nodo.malla;
      const coloresBase = nodo.coloresBase;
      if (nodo.muros && malla && coloresBase) {
        const atributo = nodo.muros.geometry.getAttribute('color') as THREE.BufferAttribute;
        const colores = atributo.array as Float32Array;
        const celdasDeVertice: Int32Array = malla.celdas;
        for (let v = 0; v < celdasDeVertice.length; v++) {
          const idx: number = celdasDeVertice[v];
          const f = Math.floor(idx / nodo.columnas);
          const c = idx % nodo.columnas;
          const celda = nodo.celdas[f]?.[c];
          const opacidad = celda ? opacidadNiebla3D(celda, ahora, fadeMs, nodo.ambiente, this.ajustesNiebla) : 0;
          const factor = coloresBase[v * 3] * (1 - opacidad);
          colores[v * 3] = factor;
          colores[v * 3 + 1] = factor;
          colores[v * 3 + 2] = factor;
        }
        atributo.needsUpdate = true;
      }
    }
  }

  // --- Entidades ----------------------------------------------------------

  dibujarEntidad(
    entidad: IEntidadRPG,
    offset: CameraOffset,
    config: GameConfig,
    mapaLaberinto?: Celda[][],
  ): void {
    if (!esEntidadVisible(entidad, offset, config, mapaLaberinto)) return;

    const visual = resolverClaveSprite(entidad, (clave) => !!this.spriteManager.obtenerSprite(clave));
    if (!visual.clave) return;

    let clave = visual.clave;
    if (!visual.esNPC) {
      const idRemoto = (entidad as { id?: string }).id;
      const custom = idRemoto ? this.mostrarAvataresCustom && !this.avataresOcultos.has(idRemoto) : true;
      const variante = this.avatarCompositor.obtenerVariante(
        clave,
        visual.clase,
        entidad.estadoActual,
        aparienciaEfectiva(visual.clase, entidad.apariencia),
        { custom },
      );
      if (variante) clave = variante;
    }

    const textura = this.texturaDeEntidad(clave);
    if (!textura) return;

    const transform = {
      dc: this.offsetMundo.colOffset - offset.colOffset,
      df: this.offsetMundo.filaOffset - offset.filaOffset,
    };
    const posicion = celdaAPosicion(entidad.visualFila, entidad.visualColumna, transform);
    const escala = entidad.escalaVisual ?? 1;
    const esLocal = this.entidadLocal === entidad;
    const esFantasma = esFantasmaEntidad(entidad);

    let registro = this.entidades.get(entidad);
    if (!registro) {
      const material = this.materialDeEntidad(clave, textura, esFantasma, esLocal);
      const sprite = new THREE.Sprite(material);
      sprite.center.set(0.5, 0);
      sprite.renderOrder = esLocal ? 1000 : 1;
      this.escena.add(sprite);

      const sombra = new THREE.Mesh(
        new THREE.CircleGeometry(0.36, 16),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      sombra.rotation.x = -Math.PI / 2;
      sombra.position.y = 0.012;
      this.escena.add(sombra);

      registro = { sprite, sombra };
      this.entidades.set(entidad, registro);
    }

    const material = registro.sprite.material as THREE.SpriteMaterial;
    const materialEsperado = this.materialDeEntidad(clave, textura, esFantasma, esLocal);
    if (material !== materialEsperado) registro.sprite.material = materialEsperado;

    registro.sprite.position.set(posicion.x, 0.02, posicion.z);
    registro.sprite.scale.set(1.0 * escala, 1.25 * escala, 1);
    registro.sombra.position.set(posicion.x, 0.012, posicion.z);
    registro.sombra.scale.setScalar(escala);

    this.entidadesVistas.add(entidad);
  }

  dibujarCuerpoFantasma(
    _entidad: IEntidadRPG,
    _offset: CameraOffset,
    _config: GameConfig,
    _mapaLaberinto?: Celda[][],
  ): void {
    /* el fantasma se representa con el propio sprite translúcido */
  }

  private texturaDeEntidad(clave: string): THREE.Texture | null {
    const cache = this.texturasEntidad.get(clave);
    if (cache) return cache;
    const info = this.spriteManager.obtenerSprite(clave);
    if (!info) return null;

    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, info.sw);
    lienzo.height = Math.max(1, info.sh);
    const ctx = lienzo.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(info.image, info.sx, info.sy, info.sw, info.sh, 0, 0, info.sw, info.sh);

    const textura = new THREE.CanvasTexture(lienzo);
    textura.magFilter = THREE.NearestFilter;
    textura.minFilter = THREE.NearestFilter;
    textura.generateMipmaps = false;
    textura.colorSpace = THREE.SRGBColorSpace;
    this.texturasEntidad.set(clave, textura);
    return textura;
  }

  private materialDeEntidad(
    clave: string,
    textura: THREE.Texture,
    esFantasma: boolean,
    esLocal: boolean,
  ): THREE.SpriteMaterial {
    const cacheKey = `${clave}|${esFantasma ? 'f' : 'v'}|${esLocal ? 'l' : 'r'}`;
    const cache = this.materialesEntidad.get(cacheKey);
    if (cache) return cache;

    const material = new THREE.SpriteMaterial({
      map: textura,
      transparent: true,
      alphaTest: 0.5,
      depthWrite: false,
      depthTest: !esLocal,
    });
    if (esFantasma) {
      material.opacity = 0.45;
      material.color.setHex(0x9fd8ff);
    }
    this.materialesEntidad.set(cacheKey, material);
    return material;
  }

  // --- Efectos ------------------------------------------------------------

  private posicionDeEfecto(x: number, y: number, offset: CameraOffset): { x: number; z: number } {
    const transform = {
      dc: this.offsetMundo.colOffset - offset.colOffset,
      df: this.offsetMundo.filaOffset - offset.filaOffset,
    };
    const p = celdaAPosicion(y, x, transform);
    return { x: p.x, z: p.z };
  }

  private efecto(
    dueno: object,
    crear: () => { geometria: THREE.BufferGeometry; material: THREE.Material },
    x: number,
    z: number,
    y: number,
    escala: number,
  ): void {
    let registro = this.efectos.get(dueno);
    if (!registro) {
      const { geometria, material } = crear();
      const objeto = new THREE.Mesh(geometria, material);
      this.escena.add(objeto);
      registro = { objeto };
      this.efectos.set(dueno, registro);
    }
    registro.objeto.position.set(x, y, z);
    registro.objeto.scale.setScalar(escala);
    this.efectosVistos.add(dueno);
  }

  dibujarProyectil(proyectil: any, offset: CameraOffset, _config: GameConfig): void {
    const x = proyectil?.x;
    const y = proyectil?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const pos = this.posicionDeEfecto(x, y, offset);
    const color = typeof proyectil.color === 'string' ? proyectil.color : '#ff8844';
    this.efecto(
      proyectil,
      () => ({
        geometria: new THREE.SphereGeometry(0.18, 8, 6),
        material: new THREE.MeshBasicMaterial({ color }),
      }),
      pos.x,
      pos.z,
      0.5,
      1,
    );
  }

  dibujarFreeze(freeze: any, offset: CameraOffset, _config: GameConfig): void {
    const x = freeze?.x;
    const y = freeze?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const restante = 1 - (Date.now() - freeze.inicio) / Math.max(1, freeze.duracion);
    if (restante <= 0) return;
    const pos = this.posicionDeEfecto(x, y, offset);
    this.efecto(
      freeze,
      () => ({
        geometria: new THREE.CircleGeometry(1, 24),
        material: new THREE.MeshBasicMaterial({
          color: 0x87cefa,
          transparent: true,
          opacity: Math.min(0.3, restante),
          depthWrite: false,
        }),
      }),
      pos.x,
      pos.z,
      0.04,
      freeze.radio ?? 1,
    );
  }

  dibujarWhirlwind(whirlwind: any, offset: CameraOffset, _config: GameConfig): void {
    const x = whirlwind?.x;
    const y = whirlwind?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const restante = 1 - (Date.now() - whirlwind.inicio) / Math.max(1, whirlwind.duracion);
    if (restante <= 0) return;
    const pos = this.posicionDeEfecto(x, y, offset);
    this.efecto(
      whirlwind,
      () => ({
        geometria: new THREE.TorusGeometry(0.6, 0.08, 6, 20),
        material: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: restante }),
      }),
      pos.x,
      pos.z,
      0.5,
      1,
    );
  }

  dibujarRadar(radar: any, offset: CameraOffset, _config: GameConfig): void {
    const x = radar?.x;
    const y = radar?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const pos = this.posicionDeEfecto(x, y, offset);
    this.efecto(
      radar,
      () => ({
        geometria: new THREE.RingGeometry(0.85, 1, 24),
        material: new THREE.MeshBasicMaterial({
          color: 0x66ccff,
          transparent: true,
          opacity: 0.5,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      }),
      pos.x,
      pos.z,
      0.04,
      1,
    );
  }

  // --- UI -----------------------------------------------------------------

  dibujarViñeta(
    colJugador: number,
    filaJugador: number,
    offset: CameraOffset,
    config: GameConfig,
  ): void {
    this.hud.dibujarViñeta(colJugador, filaJugador, offset, config);
  }

  dibujarMarcadoresMovimiento(config: GameConfig): void {
    this.hud.dibujarMarcadoresMovimiento(config);
  }

  getCtx(): CanvasRenderingContext2D {
    return this.hud.getCtx();
  }

  dibujarUI(game: any): void {
    const config: GameConfig = game.config;
    for (const [entidad, registro] of this.entidades) {
      if (!this.entidadesVistas.has(entidad)) {
        this.escena.remove(registro.sprite, registro.sombra);
        (registro.sombra.material as THREE.Material).dispose();
        registro.sombra.geometry.dispose();
        this.entidades.delete(entidad);
        continue;
      }
      this.dibujarAdornosEntidad(entidad, config);
    }
    for (const [dueno, registro] of this.efectos) {
      if (!this.efectosVistos.has(dueno)) {
        this.escena.remove(registro.objeto);
        const malla = registro.objeto as THREE.Mesh;
        malla.geometry.dispose();
        (malla.material as THREE.Material).dispose();
        this.efectos.delete(dueno);
      }
    }

    this.hud.dibujarUI(game);
    this.webgl.render(this.escena, this.camara);
    this.hudCanvas.style.display = this.canvas.style.display === 'none' ? 'none' : 'block';
  }

  /** Barra de vida y burbuja de chat proyectadas sobre el canvas 2D. */
  private dibujarAdornosEntidad(entidad: IEntidadRPG, config: GameConfig): void {
    const registro = this.entidades.get(entidad);
    if (!registro) return;
    const punto = registro.sprite.position.clone();
    punto.y += 1.25 * (entidad.escalaVisual ?? 1);
    punto.project(this.camara);
    if (punto.z > 1) return;
    const x = (punto.x * 0.5 + 0.5) * this.canvas.width;
    const y = (-punto.y * 0.5 + 0.5) * this.canvas.height;
    const offset = { colOffset: 0, filaOffset: 0 } as CameraOffset;
    this.hud.dibujarBarraVida(
      entidad,
      offset,
      config,
      undefined,
      x,
      y + config.TAMANO_CELDA / 2 - 2,
      config.TAMANO_CELDA,
    );
    this.hud.dibujarBubbleChat(entidad, offset, config, x, y);
  }
}
