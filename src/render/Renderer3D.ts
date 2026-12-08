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
import { PITCH, acotarPitch, celdaAPosicion, centroDeVista, posicionCamara } from './camara3d';
import { crearTexturaNodo, texelAjustado, texelPorCelda } from './suelo3d';
import { construirSuelo } from './sueloMalla';
import { propsDeNodo } from './props';
import { aoDeBase, crearAlbedoLadrillo, crearAlbedoPiedraLisa, crearNormalLadrillo, semillaDeTexto, tinteDeZona } from './materiales';
import { alturaDeCelda } from './desniveles';
import { construirProps } from './props3d';
import { construirArquitectura, detectarArquitectura } from './arquitectura';
import { esEntidadVisible, resolverClaveSprite, esFantasmaEntidad } from './entidadVisual';
import { Personajes3D, estadoDeEntidad, altoDeClase, personajes3dActivos, itemsDeApariencia } from './personajes3d';
import { construirMuros, esCeldaMuro } from './escenaNodo';
import { estimarMemoriaTextura, estiloDeMuros, planDeNodo, type EstiloMuros, type PlanNodo3d } from './nivelNodo3d';
import { debeRotular } from './rotulos3d';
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
/**
 * Ancho del billboard de una entidad, en celdas. El pasillo mide una celda y
 * el sprite es un quad de 32×32 con aire transparente. A 1,0 llenaba el hueco;
 * el mando pidió un 25 % menos sobre 0,8 → 0,6.
 */
const ANCHO_ENTIDAD = 0.6;

interface MallaFogable {
  mesh: THREE.Mesh;
  celdas: Int32Array;
  base: Float32Array;
  /** Si existe, la niebla se suaviza por esquina (suelo). */
  esquinas?: Int32Array;
}

interface Nodo3D {
  grupo: THREE.Group;
  nivel: NivelNodo;
  transform: { df: number; dc: number };
  filas: number;
  columnas: number;
  celdas: Celda[][];
  ambiente: Ambiente;
  /** Material de los muros de este nodo (ladrillo en mazmorra, yeso en casa). */
  estilo: EstiloMuros;
  semilla: number;
  suelo: THREE.Mesh | null;
  muros: THREE.Mesh | null;
  texturaSuelo: THREE.CanvasTexture | null;
  tapas: THREE.Mesh | null;
  fogables: MallaFogable[];
  /** Política de niebla decidida por `planDeNodo` (el smoke la verifica). */
  niebla: PlanNodo3d['niebla'];
  propsSolidos: THREE.Mesh | null;
  propsBrillos: THREE.Mesh | null;
  /** Conteo de props por tipo (lo lee el smoke de la casa). */
  propsPorTipo: Record<string, number>;
  luces: THREE.Vector3[];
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

  /** Personajes articulados (rama experimental, bandera `?p3d=1`). */
  private personajes3d = new Personajes3D();
  /** Altura final de cada rig, para colgar la barra de vida de la coronilla. */
  private alturasRig = new Map<IEntidadRPG, number>();
  private personajes3dListos = personajes3dActivos();

  private entidades = new Map<IEntidadRPG, Entidad3D>();
  private entidadesVistas = new Set<IEntidadRPG>();

  private efectos = new Map<object, Efecto3D>();
  private efectosVistos = new Set<object>();

  private ambiental!: THREE.AmbientLight;
  private direccional!: THREE.DirectionalLight;
  private linterna!: THREE.PointLight;
  private lucesAntorcha: THREE.PointLight[] = [];
  private materialMurosBase: THREE.MeshStandardMaterial | null = null;
  private materialYesoBase: THREE.MeshStandardMaterial | null = null;

  private ultimaNieblaMs = 0;
  private nodoActivo: Nodo3D | null = null;
  private alturaCamara = 0;

  // Órbita: yaw libre, pitch acotado y zoom propio.
  private yaw = 0;
  private pitch = PITCH;
  private zoomCamara = 1;
  private arrastrando = false;
  private ultimoPuntero = { x: 0, y: 0 };
  private distanciaToques = 0;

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

    // Suelo de fondo: los nodos lejanos (o los que aun no tienen malla) no
    // dibujan suelo, y lo que se veia era el vacio del fondo: manchas negras
    // que se leian como agujeros en el mapa. Un plano grande por debajo de las
    // baldosas lo tapa sin tapar nada del juego.
    const fondoSuelo = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshBasicMaterial({ color: 0x1b2536 }),
    );
    fondoSuelo.rotation.x = -Math.PI / 2;
    fondoSuelo.position.y = -0.06;
    fondoSuelo.renderOrder = -1;
    this.escena.add(fondoSuelo);

    this.camara = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);

    this.ambiental = new THREE.AmbientLight(0xffffff, 1.35);
    this.direccional = new THREE.DirectionalLight(0xfff0d0, 0.45);
    // Linterna del jugador: da calidez y profundidad cerca, y se integra con
    // la penumbra de la niebla.
    // 45/15 daba un charco tan corto que casi no se notaba sobre la niebla;
    // 70/18 lo hace legible sin inundar la escena.
    this.linterna = new THREE.PointLight(0xffc27a, 70, 18, 1.5);
    this.escena.add(this.linterna);
    for (let i = 0; i < 4; i++) {
      const luz = new THREE.PointLight(0xffa050, 0, 9, 1.6);
      this.escena.add(luz);
      this.lucesAntorcha.push(luz);
    }
    this.direccional.position.set(-6, 14, 8);
    this.escena.add(this.ambiental, this.direccional);

    this.ajustesNiebla = leerAjustesNiebla(typeof localStorage !== 'undefined' ? localStorage : null);
    this.configurarSombras();
    this.conectarCamara();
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
    nodoActivoId?: string,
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

    this.nodoActivo = (nodoActivoId ? this.nodos.get(nodoActivoId) : undefined)
      ?? this.nodos.values().next().value
      ?? null;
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
    const plan = planDeNodo(nivel, ambiente);
    const estilo = estiloDeMuros(ambiente);
    if (plan.suelo === 'ninguno') return;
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
      estilo,
      semilla: semillaDeTexto(id),
      suelo: null,
      muros: null,
      texturaSuelo: null,
      tapas: null,
      fogables: [],
      niebla: plan.niebla,
      propsSolidos: null,
      propsBrillos: null,
      propsPorTipo: {},
      luces: [],
      valido: true,
    };

    // Suelo: textura desde el cache 2D.
    const texelBase = texelPorCelda(ambiente);
    const texel = texelAjustado(entry.nodo.filas, entry.nodo.columnas, texelBase);
    // En lod el suelo es un plano con la miniatura; en hot/activo, geometría
    // por celda (recibe luz y sombra y se ve bien desde cualquier ángulo).
    const esPlano = plan.suelo === 'plano';
    // El plano LOD pinta suelo y muros dentro de la textura (no hay geometría
    // de muro); la malla pinta solo el suelo porque los muros son 3D.
    const lienzo = crearTexturaNodo(entry.nodo, config, texel, ambiente, this.spriteManager, esPlano);
    const textura = new THREE.CanvasTexture(lienzo);
    textura.magFilter = THREE.NearestFilter;
    textura.minFilter = THREE.NearestFilter;
    textura.generateMipmaps = false;
    textura.colorSpace = THREE.SRGBColorSpace;

    let suelo: THREE.Mesh;
    if (esPlano) {
      suelo = new THREE.Mesh(
        new THREE.PlaneGeometry(entry.nodo.columnas, entry.nodo.filas),
        new THREE.MeshBasicMaterial({ map: textura }),
      );
      suelo.rotation.x = -Math.PI / 2;
      suelo.position.set(entry.nodo.columnas / 2, 0, entry.nodo.filas / 2);
    } else {
      const mallaSuelo = construirSuelo(
        entry.nodo.filas,
        entry.nodo.columnas,
        (f, c) => {
          const celda = entry.nodo.celdas[f]?.[c];
          return !!celda && !esCeldaMuro(celda);
        },
        (f, c) => {
          const celda = entry.nodo.celdas[f]?.[c];
          return celda ? alturaDeCelda(celda) : 0;
        },
      );
      const geometriaSuelo = new THREE.BufferGeometry();
      geometriaSuelo.setAttribute('position', new THREE.BufferAttribute(mallaSuelo.posiciones, 3));
      geometriaSuelo.setAttribute('normal', new THREE.BufferAttribute(mallaSuelo.normales, 3));
      geometriaSuelo.setAttribute('uv', new THREE.BufferAttribute(mallaSuelo.uvs, 2));
      geometriaSuelo.setAttribute('color', new THREE.BufferAttribute(mallaSuelo.base, 3));
      geometriaSuelo.setIndex(new THREE.BufferAttribute(mallaSuelo.indices, 1));
      geometriaSuelo.computeBoundingSphere();
      suelo = new THREE.Mesh(
        geometriaSuelo,
        new THREE.MeshLambertMaterial({ map: textura, vertexColors: true }),
      );
      suelo.receiveShadow = true;
      nodo.fogables.push({
        mesh: suelo,
        celdas: mallaSuelo.celdasVertice,
        // COPIA, no la misma: `aplicarNieblaNodo` escribe el resultado encima
        // de `base`. Compartiendo el array, cada pasada de niebla multiplicaba
        // lo ya oscurecido y el suelo acababa en negro absoluto para siempre.
        base: mallaSuelo.base.slice(),
        esquinas: mallaSuelo.esquinas,
      });
    }
    grupo.add(suelo);
    nodo.suelo = suelo;
    nodo.texturaSuelo = textura;

    // Muros de piedra solo donde el plan los pide (mazmorra/casa); en
    // campo/exterior los bloques son árboles o rocas (props), no cajas.
    if (plan.muros) {
      const esPiso = (f: number, c: number): boolean => {
          const celda = entry.nodo.celdas[f]?.[c];
          return !!celda && !esCeldaMuro(celda);
        };
        const malla = construirMuros(
          entry.nodo.celdas,
          entry.nodo.filas,
          entry.nodo.columnas,
          ALTURA_MURO,
          esPiso,
        );
        if (malla.cajas > 0) {
          const semilla = semillaDeTexto(entry.nodo.id);
          const construir = (
            parte: { posiciones: Float32Array; normales: Float32Array; uvs: Float32Array; colores: Float32Array; indices: Uint32Array; celdas: Int32Array },
            material: THREE.Material,
          ): THREE.Mesh => {
            const geometria = new THREE.BufferGeometry();
            geometria.setAttribute('position', new THREE.BufferAttribute(parte.posiciones, 3));
            geometria.setAttribute('normal', new THREE.BufferAttribute(parte.normales, 3));
            geometria.setAttribute('uv', new THREE.BufferAttribute(parte.uvs, 2));
            geometria.setIndex(new THREE.BufferAttribute(parte.indices, 1));

            // Color final = sombra de cara × tinte de zona × AO de base.
            // El tinte de piedra es solo de mazmorra: el yeso de casa va limpio.
            const base = new Float32Array(parte.colores.length);
            for (let v = 0; v < parte.celdas.length; v++) {
              const idx = parte.celdas[v];
              const f = Math.floor(idx / entry.nodo.columnas);
              const c = idx % entry.nodo.columnas;
              const tinte = estilo === 'ladrillo' ? tinteDeZona(f, c, semilla) : { r: 1, g: 1, b: 1 };
              const ao = aoDeBase(parte.posiciones[v * 3 + 1], ALTURA_MURO);
              base[v * 3] = parte.colores[v * 3] * tinte.r * ao;
              base[v * 3 + 1] = parte.colores[v * 3] * tinte.g * ao;
              base[v * 3 + 2] = parte.colores[v * 3] * tinte.b * ao;
            }
            geometria.setAttribute('color', new THREE.BufferAttribute(base, 3));
            geometria.computeBoundingSphere();

            const mesh = new THREE.Mesh(geometria, material);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            grupo.add(mesh);
            nodo.fogables.push({ mesh, celdas: parte.celdas, base: (base as Float32Array).slice() });
            return mesh;
          };

          nodo.muros = construir(malla.lados, this.materialDeMuros(estilo));
          nodo.tapas = construir(malla.tapas, this.materialDeTapas());
        }

        // Arquitectura: pilares en esquinas, arcos en pasillos y antorchas.
        const mallaArq = plan.arquitectura
          ? construirArquitectura(
              detectarArquitectura(
                entry.nodo.celdas,
                entry.nodo.filas,
                entry.nodo.columnas,
                esPiso,
                nodo.semilla,
              ),
              entry.nodo.filas,
              entry.nodo.columnas,
            )
          : null;
        if (mallaArq?.solidos) {
          const solidos = new THREE.Mesh(mallaArq.solidos, this.materialDeTapas());
          solidos.castShadow = true;
          solidos.receiveShadow = true;
          grupo.add(solidos);
          nodo.fogables.push({
            mesh: solidos,
            celdas: mallaArq.celdasSolidos,
            base: new Float32Array(solidos.geometry.getAttribute('color').array as Float32Array),
          });
        }
        if (mallaArq?.brillos) {
          const brillos = new THREE.Mesh(mallaArq.brillos, this.materialBrillos());
          grupo.add(brillos);
          nodo.fogables.push({
            mesh: brillos,
            celdas: mallaArq.celdasBrillos,
            base: new Float32Array(brillos.geometry.getAttribute('color').array as Float32Array),
          });
        }
        nodo.luces = mallaArq?.luces ?? [];
      }

    if (plan.props) {
      // Props del escenario: cofres, salida, portales, puertas, árboles y rocas.
      const props = propsDeNodo(entry.nodo.celdas, entry.nodo.filas, entry.nodo.columnas, ambiente);
      for (const prop of props) {
        nodo.propsPorTipo[prop.tipo] = (nodo.propsPorTipo[prop.tipo] ?? 0) + 1;
      }
      if (props.length > 0) {
        const mallaProps = construirProps(props, entry.nodo.columnas);
        const alturaDe = (f: number, c: number): number => {
          const celda = entry.nodo.celdas[f]?.[c];
          return celda ? alturaDeCelda(celda) : 0;
        };
        const subirAlSuelo = (geometria: THREE.BufferGeometry, celdas: Int32Array): void => {
          const atributo = geometria.getAttribute('position') as THREE.BufferAttribute;
          for (let v = 0; v < celdas.length; v++) {
            const idx = celdas[v];
            const f = Math.floor(idx / entry.nodo.columnas);
            const c = idx % entry.nodo.columnas;
            atributo.setY(v, atributo.getY(v) + alturaDe(f, c));
          }
          atributo.needsUpdate = true;
          geometria.computeBoundingSphere();
        };
        if (mallaProps.solidos) {
          subirAlSuelo(mallaProps.solidos, mallaProps.celdasSolidos);
          const solidos = new THREE.Mesh(mallaProps.solidos, this.materialProps());
          solidos.castShadow = true;
          solidos.receiveShadow = true;
          grupo.add(solidos);
          nodo.propsSolidos = solidos;
          const colores = solidos.geometry.getAttribute('color').array as Float32Array;
          nodo.fogables.push({ mesh: solidos, celdas: mallaProps.celdasSolidos, base: Float32Array.from(colores) });
        }
        if (mallaProps.brillos) {
          subirAlSuelo(mallaProps.brillos, mallaProps.celdasBrillos);
          const brillos = new THREE.Mesh(mallaProps.brillos, this.materialBrillos());
          grupo.add(brillos);
          nodo.propsBrillos = brillos;
          nodo.fogables.push({
            mesh: brillos,
            celdas: mallaProps.celdasBrillos,
            base: new Float32Array(brillos.geometry.getAttribute('color').array as Float32Array),
          });
        }
      }

    }

    this.nodos.set(id, nodo);

    // `hot` no recalcula niebla cada tick: se hornea una vez para no enseñar
    // celdas no exploradas en el borde de pantalla ni gastar CPU sin retorno.
    if (plan.niebla === 'bake') {
      const fadeMs = this.persistenciaNiebla ?? config.TIEMPO_DESVANECIMIENTO_NIEBLA;
      this.aplicarNieblaNodo(nodo, Date.now(), fadeMs);
    }
  }

  private materialTapasBase: THREE.MeshStandardMaterial | null = null;

  private materialDeTapas(): THREE.MeshStandardMaterial {
    if (!this.materialTapasBase) {
      const albedo = new THREE.CanvasTexture(crearAlbedoPiedraLisa(32, 32, 5));
      albedo.wrapS = THREE.RepeatWrapping;
      albedo.wrapT = THREE.RepeatWrapping;
      albedo.magFilter = THREE.NearestFilter;
      albedo.minFilter = THREE.NearestFilter;
      albedo.generateMipmaps = false;
      albedo.colorSpace = THREE.SRGBColorSpace;
      this.materialTapasBase = new THREE.MeshStandardMaterial({
        map: albedo,
        roughness: 0.95,
        metalness: 0.01,
        vertexColors: true,
      });
    }
    return this.materialTapasBase;
  }

  private materialPropsBase: THREE.MeshLambertMaterial | null = null;
  private materialBrillosBase: THREE.MeshBasicMaterial | null = null;

  private materialProps(): THREE.MeshLambertMaterial {
    if (!this.materialPropsBase) {
      this.materialPropsBase = new THREE.MeshLambertMaterial({ vertexColors: true });
    }
    return this.materialPropsBase;
  }

  private materialBrillos(): THREE.MeshBasicMaterial {
    if (!this.materialBrillosBase) {
      this.materialBrillosBase = new THREE.MeshBasicMaterial({ vertexColors: true });
    }
    return this.materialBrillosBase;
  }

  private materialDeMuros(estilo: EstiloMuros = 'ladrillo'): THREE.MeshStandardMaterial {
    if (estilo === 'yeso') {
      if (!this.materialYesoBase) {
        this.materialYesoBase = new THREE.MeshStandardMaterial({
          color: 0xcbb894,
          roughness: 0.95,
          metalness: 0.01,
          vertexColors: true,
        });
      }
      return this.materialYesoBase;
    }
    if (!this.materialMurosBase) {
      const albedo = new THREE.CanvasTexture(crearAlbedoLadrillo(32, 32, 7));
      const normal = new THREE.CanvasTexture(crearNormalLadrillo(32, 32));
      for (const textura of [albedo, normal]) {
        textura.wrapS = THREE.RepeatWrapping;
        textura.wrapT = THREE.RepeatWrapping;
        textura.magFilter = THREE.NearestFilter;
        textura.minFilter = THREE.NearestFilter;
        textura.generateMipmaps = false;
      }
      albedo.colorSpace = THREE.SRGBColorSpace;
      this.materialMurosBase = new THREE.MeshStandardMaterial({
        map: albedo,
        normalMap: normal,
        roughness: 0.92,
        metalness: 0.02,
        vertexColors: true,
      });
    }
    return this.materialMurosBase;
  }

  private liberarNodo(id: string): void {
    const nodo = this.nodos.get(id);
    if (!nodo) return;
    this.escena.remove(nodo.grupo);
    nodo.suelo?.geometry.dispose();
    (nodo.suelo?.material as THREE.Material | undefined)?.dispose();
    nodo.texturaSuelo?.dispose();
    nodo.muros?.geometry.dispose();
    nodo.tapas?.geometry.dispose();
    nodo.propsSolidos?.geometry.dispose();
    nodo.propsBrillos?.geometry.dispose();
    this.nodos.delete(id);
  }

  /** Altura visual del suelo de una celda del nodo activo. */
  private alturaEnCelda(fila: number, columna: number): number {
    const nodo = this.nodoActivo;
    if (!nodo) return 0;
    const f = Math.round(fila);
    const c = Math.round(columna);
    const celda = nodo.celdas[f]?.[c];
    return celda ? alturaDeCelda(celda) : 0;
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
    // Altura del suelo bajo el centro de la vista, con suavizado para que los
    // escalones no den un salto seco a la cámara.
    let alturaObjetivo = 0;
    const nodo = this.nodoActivo;
    if (nodo) {
      const f = Math.round(centro.z - nodo.transform.df);
      const c = Math.round(centro.x - nodo.transform.dc);
      const celda = nodo.celdas[f]?.[c];
      if (celda) alturaObjetivo = alturaDeCelda(celda);
    }
    this.alturaCamara += (alturaObjetivo - this.alturaCamara) * 0.12;

    const posicion = posicionCamara(centro, config.zoom * this.zoomCamara, this.yaw, this.pitch);
    this.camara.position.set(posicion.x, posicion.y + this.alturaCamara, posicion.z);
    this.camara.lookAt(centro.x, this.alturaCamara + 0.35, centro.z);
    if (this.direccional.castShadow) {
      this.direccional.position.set(centro.x - 10, this.alturaCamara + 20, centro.z + 12);
      this.direccional.target.position.set(centro.x, this.alturaCamara, centro.z);
      this.direccional.target.updateMatrixWorld();
    }
    this.actualizarAntorchas(centro);
  }

  /** Asigna las 4 luces a las antorchas más cercanas del nodo activo. */
  private actualizarAntorchas(centro: { x: number; z: number }): void {
    const nodo = this.nodoActivo;
    if (!nodo || nodo.luces.length === 0) {
      for (const luz of this.lucesAntorcha) luz.intensity = 0;
      return;
    }
    const t = nodo.transform;
    const cercanas = nodo.luces
      .map((v) => ({
        v,
        d: (v.x + t.dc - centro.x) ** 2 + (v.z + t.df - centro.z) ** 2,
      }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lucesAntorcha.length);
    // Las cuatro luces se reasignan a las antorchas mas cercanas al cambiar de
    // sala. Colocandolas de golpe (lo que hacia antes) la luz saltaba de una
    // antorcha a otra y la habitacion entera cambiaba de golpe: se veia como si
    // la iluminacion fuese erratica. Se interpolan posicion e intensidad.
    const k = 0.14;
    this.lucesAntorcha.forEach((luz, i) => {
      const c = cercanas[i];
      if (!c) {
        luz.intensity += (0 - luz.intensity) * k;
        return;
      }
      luz.position.x += (c.v.x + t.dc - luz.position.x) * k;
      luz.position.y += (c.v.y - luz.position.y) * k;
      luz.position.z += (c.v.z + t.df - luz.position.z) * k;
      luz.intensity += (22 - luz.intensity) * k;
    });

    // La direccional viaja con el jugador. Con el frustum de sombra fijo (±26)
    // y la luz clavada en el origen, al alejarse la sombra se salia del mapa y
    // las salas se iluminaban de forma distinta segun donde estuvieras.
    this.direccional.position.set(centro.x - 6, 14, centro.z + 8);
    this.direccional.target.position.set(centro.x, 0, centro.z);
    this.direccional.target.updateMatrixWorld();
  }

  /** Sombras reales en escritorio; en móvil se quedan en blob por presupuesto. */
  private configurarSombras(): void {
    const esMovil = typeof window !== 'undefined'
      && ((window.matchMedia?.('(pointer: coarse)').matches ?? false) || window.innerWidth < 720);
    this.webgl.shadowMap.enabled = !esMovil;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.direccional.castShadow = !esMovil;
    this.direccional.shadow.mapSize.set(1024, 1024);
    const camaraSombra = this.direccional.shadow.camera;
    // ±16 y no ±26: la luz sigue al jugador, asi que no hace falta cubrir el
    // nivel entero y la sombra gana resolucion.
    camaraSombra.left = -16;
    camaraSombra.right = 16;
    camaraSombra.top = 16;
    camaraSombra.bottom = -16;
    camaraSombra.near = 1;
    camaraSombra.far = 90;
    camaraSombra.updateProjectionMatrix();
    this.direccional.shadow.bias = -0.0015;
    this.escena.add(this.direccional.target);
  }

  /** Órbita con botón derecho/central, rueda, dos dedos y Q/E/R. */
  private conectarCamara(): void {
    const canvas = this.canvas;
    canvas.addEventListener('contextmenu', (evento) => evento.preventDefault());

    canvas.addEventListener('pointerdown', (evento) => {
      if (evento.button !== 2 && evento.button !== 1) return;
      this.arrastrando = true;
      this.ultimoPuntero = { x: evento.clientX, y: evento.clientY };
      canvas.setPointerCapture?.(evento.pointerId);
      evento.preventDefault();
    });

    canvas.addEventListener('pointermove', (evento) => {
      if (!this.arrastrando) return;
      const dx = evento.clientX - this.ultimoPuntero.x;
      const dy = evento.clientY - this.ultimoPuntero.y;
      this.ultimoPuntero = { x: evento.clientX, y: evento.clientY };
      this.yaw -= dx * 0.006;
      this.pitch = acotarPitch(this.pitch + dy * 0.004);
    });

    window.addEventListener('pointerup', () => { this.arrastrando = false; });

    canvas.addEventListener('wheel', (evento) => {
      evento.preventDefault();
      this.zoomCamara = Math.min(2.2, Math.max(0.55, this.zoomCamara * (1 - evento.deltaY * 0.0012)));
    }, { passive: false });

    const centroDeDos = (a: Touch, b: Touch) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
    const distanciaDeDos = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    canvas.addEventListener('touchstart', (evento) => {
      if (evento.touches.length !== 2) return;
      const [a, b] = [evento.touches[0], evento.touches[1]];
      this.ultimoPuntero = centroDeDos(a, b);
      this.distanciaToques = distanciaDeDos(a, b);
      evento.preventDefault();
    }, { passive: false });

    canvas.addEventListener('touchmove', (evento) => {
      if (evento.touches.length !== 2) return;
      const [a, b] = [evento.touches[0], evento.touches[1]];
      const centro = centroDeDos(a, b);
      const distancia = distanciaDeDos(a, b);
      this.yaw -= (centro.x - this.ultimoPuntero.x) * 0.006;
      this.pitch = acotarPitch(this.pitch + (centro.y - this.ultimoPuntero.y) * 0.004);
      if (this.distanciaToques > 0 && distancia > 0) {
        this.zoomCamara = Math.min(2.2, Math.max(0.55, this.zoomCamara * (this.distanciaToques / distancia)));
      }
      this.ultimoPuntero = centro;
      this.distanciaToques = distancia;
      evento.preventDefault();
    }, { passive: false });

    window.addEventListener('keydown', (evento) => {
      if (evento.ctrlKey || evento.metaKey || evento.altKey) return;
      const activo = document.activeElement as HTMLElement | null;
      if (activo && (activo.tagName === 'INPUT' || activo.tagName === 'TEXTAREA')) return;
      const tecla = evento.key.toLowerCase();
      if (tecla === 'q') this.yaw += Math.PI / 12;
      else if (tecla === 'e') this.yaw -= Math.PI / 12;
      else if (tecla === 'r') {
        this.yaw = 0;
        this.pitch = PITCH;
        this.zoomCamara = 1;
      }
    });
  }

  /** Dirección de movimiento a partir de un toque, corregida por el giro de cámara. */
  direccionTap(dx: number, dy: number): { df: number; dc: number } {
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    const dc = dx * cos + dy * sin;
    const df = -dx * sin + dy * cos;
    if (Math.abs(dc) > Math.abs(df)) return { df: 0, dc: dc > 0 ? 1 : -1 };
    return { df: df > 0 ? 1 : -1, dc: 0 };
  }

  /** Brújula: dónde queda el norte con la cámara girada. */
  private dibujarBrujula(config: GameConfig): void {
    const ctx = this.hud.getCtx();
    const cx = this.canvas.width / 2;
    const cy = config.ALTO_UI_TOP + 24;
    const radio = 14;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radio, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.30)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const nx = cx + Math.sin(this.yaw) * (radio - 6);
    const ny = cy - Math.cos(this.yaw) * (radio - 6);
    ctx.fillStyle = '#ff6b6b';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
    ctx.restore();
  }

  /** Opacidad media de las 4 celdas que comparten una esquina (suavizado). */
  private opacidadEsquina(nodo: Nodo3D, esquina: number, ahora: number, fadeMs: number): number {
    const cf = Math.floor(esquina / (nodo.columnas + 1));
    const cc = esquina % (nodo.columnas + 1);
    let suma = 0;
    let cuenta = 0;
    for (const f of [cf - 1, cf]) {
      for (const c of [cc - 1, cc]) {
        if (f < 0 || c < 0 || f >= nodo.filas || c >= nodo.columnas) continue;
        const celda = nodo.celdas[f]?.[c];
        if (!celda) continue;
        suma += opacidadNiebla3D(celda, ahora, fadeMs, nodo.ambiente, this.ajustesNiebla);
        cuenta++;
      }
    }
    return cuenta > 0 ? suma / cuenta : 1;
  }

  private actualizarNiebla(config: GameConfig): void {
    const ahora = Date.now();
    // La penumbra evoluciona con el tiempo también si el jugador no se mueve:
    // hay que refrescar siempre (a 3–4 Hz basta y sobra para 80×80 celdas).
    if (ahora - this.ultimaNieblaMs < INTERVALO_NIEBLA_MS) return;
    this.ultimaNieblaMs = ahora;
    const fadeMs = this.persistenciaNiebla ?? config.TIEMPO_DESVANECIMIENTO_NIEBLA;

    const nodoJugador = this.nodoDelJugador();
    for (const nodo of this.nodos.values()) {
      // El nodo donde esta el jugador se refresca SIEMPRE, aunque su plan diga
      // 'bake'. Con la politica de bake la niebla se cocia una vez, en el estado
      // en que el nodo se creo: si se creo lejos, el suelo quedaba negro para
      // siempre y solo se veia iluminado el sitio del que venias.
      const viveAqui = nodo === nodoJugador;
      if (nodo.niebla !== 'viva' && !viveAqui) continue;
      this.aplicarNieblaNodo(nodo, ahora, fadeMs);
    }
  }

  /** Nodo del grafo de mundo en el que esta el jugador (o null). */
  private nodoDelJugador(): Nodo3D | null {
    const yo = this.entidadLocal;
    if (!yo) return null;
    for (const nodo of this.nodos.values()) {
      const t = nodo.transform;
      const c = yo.visualColumna - t.dc;
      const f = yo.visualFila - t.df;
      if (c >= -0.5 && f >= -0.5 && c < nodo.columnas + 0.5 && f < nodo.filas + 0.5) return nodo;
    }
    return null;
  }

  /** Una pasada de niebla: cada tick si es `viva`, una sola vez si es `bake`. */
  private aplicarNieblaNodo(nodo: Nodo3D, ahora: number, fadeMs: number): void {
    // Muros y props de celdas ocultas se oscurecen (color por vértice).
    for (const fogable of nodo.fogables) {
      const atributo = fogable.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
      const colores = atributo.array as Float32Array;
      for (let v = 0; v < fogable.celdas.length; v++) {
        let opacidad: number;
        if (fogable.esquinas && this.ajustesNiebla.suave) {
          opacidad = this.opacidadEsquina(nodo, fogable.esquinas[v], ahora, fadeMs);
        } else {
          const idx: number = fogable.celdas[v];
          const f = Math.floor(idx / nodo.columnas);
          const c = idx % nodo.columnas;
          const celda = nodo.celdas[f]?.[c];
          opacidad = celda ? opacidadNiebla3D(celda, ahora, fadeMs, nodo.ambiente, this.ajustesNiebla) : 0;
        }
        const factor = 1 - opacidad;
        colores[v * 3] = fogable.base[v * 3] * factor;
        colores[v * 3 + 1] = fogable.base[v * 3 + 1] * factor;
        colores[v * 3 + 2] = fogable.base[v * 3 + 2] * factor;
      }
      atributo.needsUpdate = true;
    }
  }

  /** Presupuesto vivo: lo que el smoke de F4 compara contra spec §8. */
  estadisticas(): { nodos: number; texturasMB: number; triangulos: number; drawCalls: number; entidades: number; estilosMuros: EstiloMuros[] } {
    let bytes = 0;
    let triangulos = 0;
    const estilos = new Set<EstiloMuros>();
    const sumarTextura = (imagen: { width?: number; height?: number } | undefined): void => {
      if (imagen?.width && imagen?.height) bytes += estimarMemoriaTextura(imagen.width, imagen.height);
    };
    for (const nodo of this.nodos.values()) {
      estilos.add(nodo.estilo);
      sumarTextura(nodo.texturaSuelo?.image as { width?: number; height?: number } | undefined);
      for (const hijo of nodo.grupo.children) {
        const malla = hijo as THREE.Mesh;
        if (!malla.isMesh || !malla.geometry) continue;
        const indice = malla.geometry.index;
        triangulos += indice ? indice.count / 3 : (malla.geometry.getAttribute('position')?.count ?? 0) / 3;
      }
    }
    for (const textura of this.texturasEntidad.values()) {
      sumarTextura(textura.image as { width?: number; height?: number } | undefined);
    }
    return {
      nodos: this.nodos.size,
      texturasMB: Math.round((bytes / (1024 * 1024)) * 10) / 10,
      triangulos: Math.round(triangulos),
      drawCalls: this.webgl.info.render.calls,
      entidades: this.entidades.size,
      estilosMuros: [...estilos],
    };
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
    if (!visual.clave) {
      // Muerto sin arte de sprite: no hay textura que poner, pero el rig 3D,
      // si lo tiene, necesita que se le siga hablando o se queda de pie.
      this.sincronizarCadaver(entidad, visual.clase, offset);
      return;
    }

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
        new THREE.CircleGeometry(0.36 * ANCHO_ENTIDAD, 16),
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

    const ySuelo = this.alturaEnCelda(entidad.visualFila, entidad.visualColumna);
    registro.sprite.position.set(posicion.x, ySuelo + 0.02, posicion.z);
    registro.sprite.scale.set(ANCHO_ENTIDAD * escala, ANCHO_ENTIDAD * 1.25 * escala, 1);
    registro.sombra.position.set(posicion.x, ySuelo + 0.012, posicion.z);
    registro.sombra.scale.setScalar(escala);

    this.sincronizarPersonaje3D(entidad, visual.clase, posicion, ySuelo, registro);

    this.entidadesVistas.add(entidad);
  }

  /**
   * Cadáver sin arte de sprite: mantiene vivo su rig 3D para que la caída se
   * reproduzca. Sin esto el personaje se queda en la última pose de su vida,
   * de pie y sin moverse, porque nadie vuelve a llamar a su animación.
   */
  private sincronizarCadaver(entidad: IEntidadRPG, clase: string, offset: CameraOffset): void {
    if (!this.personajes3dListos) return;
    const altoBase = altoDeClase(clase);
    if (altoBase === null) return;
    const rig = this.personajes3d.rigPara(entidad, clase, altoBase);
    if (!rig) return;

    const transform = {
      dc: this.offsetMundo.colOffset - offset.colOffset,
      df: this.offsetMundo.filaOffset - offset.filaOffset,
    };
    const posicion = celdaAPosicion(entidad.visualFila, entidad.visualColumna, transform);
    const ySuelo = this.alturaEnCelda(entidad.visualFila, entidad.visualColumna);
    if (rig.raiz.parent !== this.escena) this.escena.add(rig.raiz);
    rig.raiz.position.set(posicion.x, ySuelo, posicion.z);
    rig.setEstado('fallen');
    rig.orientar(posicion.x, posicion.z);

    const registro = this.entidades.get(entidad);
    if (registro) registro.sprite.visible = false;
    this.entidadesVistas.add(entidad);
  }

  /**
   * Si hay modelo 3D para la clase, lo coloca y oculta el sprite. Si no, deja
   * el sprite tal cual: el fallback siempre está.
   */
  private sincronizarPersonaje3D(
    entidad: IEntidadRPG,
    clase: string,
    posicion: { x: number; z: number },
    ySuelo: number,
    registro: Entidad3D,
  ): void {
    if (!this.personajes3dListos) return;
    const altoBase = altoDeClase(clase);
    if (altoBase === null) return;

    // El modelo se elige por clase Y género, y encima se montan los items que
    // lleve puestos: el equipo no es de ninguna clase.
    this.personajes3d.prepararEquipo(clase, entidad.apariencia?.genero, itemsDeApariencia(entidad.apariencia, clase));
    // `escalaVisual` es el zoom del sprite (1,5 en los enemigos): no es el tamaño
    // del cuerpo. El rig mide lo que diga la tabla de la clase, o los NPCs
    // saldrían un 50 % más altos de lo que dice su clase.
    const rig = this.personajes3d.rigPara(entidad, clase, altoBase);
    if (!rig) return; // aún cargando: seguimos con el sprite

    if (rig.raiz.parent !== this.escena) this.escena.add(rig.raiz);
    rig.raiz.position.set(posicion.x, ySuelo, posicion.z);
    rig.setEstado(estadoDeEntidad(entidad));
    rig.orientar(posicion.x, posicion.z);
    // El equipo sale de lo que lleve puesto la entidad, no de un criterio fijo:
    // el creador de personajes ya guarda las ranuras en `apariencia.piezas`.
    const piezas = entidad.apariencia?.piezas;
    // El equipo real de la entidad decide también la POSE: con filo ataca con
    // el arma, sin él pega un puñetazo; con escudo bloquea, sin él se cubre con
    // los antebrazos. Los NPCs llevan su arma dentro del GLB (sin inventario).
    const equipoEntidad = (entidad as unknown as { equipo?: Record<string, string | null> }).equipo;
    rig.aplicarEquipo({
      casco: Boolean(piezas?.casco),
      peto: Boolean(piezas?.torso),
      escudo: Boolean(equipoEntidad?.escudo),
      arma: equipoEntidad ? Boolean(equipoEntidad.mano_derecha) : true,
    });

    registro.sprite.visible = false;
    const altoFinal = altoBase;
    this.alturasRig.set(entidad, altoFinal);
    registro.sombra.scale.setScalar((altoFinal / ANCHO_ENTIDAD) * 0.78);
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
  ): THREE.Mesh | null {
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
    return registro.objeto instanceof THREE.Mesh ? registro.objeto : null;
  }

  dibujarProyectil(proyectil: any, offset: CameraOffset, _config: GameConfig): void {
    // `dibX/dibY` los pone el bucle con la posicion interpolada del vuelo: `x/y`
    // son el origen del disparo y con ellos el proyectil se quedaba clavado en
    // la celda desde la que salio.
    const x = proyectil?.dibX ?? proyectil?.x;
    const y = proyectil?.dibY ?? proyectil?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const pos = this.posicionDeEfecto(x, y, offset);
    const color = typeof proyectil.color === 'string' ? proyectil.color : '#ff8844';
    const yBase = this.alturaEnCelda(y, x);
    // El proyectil iba a 0,5 fijos sobre el suelo: media celda es la altura de
    // la cabeza, asi que una bola roja quieta se leia como "algo flota sobre el
    // personaje". Ahora sube y baja en arco mientras vuela.
    const pct = typeof proyectil?.pct === 'number' ? Math.min(1, Math.max(0, proyectil.pct)) : 0;
    const arco = Math.sin(pct * Math.PI) * 0.35;
    const malla = this.efecto(
      proyectil,
      () => ({
        geometria: new THREE.SphereGeometry(0.18, 8, 6),
        material: new THREE.MeshBasicMaterial({ color }),
      }),
      pos.x,
      pos.z,
      yBase + 0.40 + arco,
      1,
    );
    // La bola de fuego no debe ser una canica lisa: late como una llama.
    if (malla) malla.scale.setScalar(0.85 + 0.25 * Math.sin(Date.now() / 45 + pos.x * 3));
  }

  dibujarFreeze(freeze: any, offset: CameraOffset, _config: GameConfig): void {
    const x = freeze?.x;
    const y = freeze?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const restante = 1 - (Date.now() - freeze.inicio) / Math.max(1, freeze.duracion);
    if (restante <= 0) return;
    const pos = this.posicionDeEfecto(x, y, offset);
    const yBase = this.alturaEnCelda(y, x);
    const malla = this.efecto(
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
      yBase + 0.04,
      freeze.radio ?? 1,
    );
    if (malla) {
      // El circulo nace de pie: CircleGeometry vive en el plano XY y hay que
      // tumbarlo, o se ve como un aro vertical en mitad de la sala.
      malla.rotation.x = -Math.PI / 2;
      const mat = malla.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.3, restante * 0.3 + 0.05);
    }
  }

  dibujarWhirlwind(whirlwind: any, offset: CameraOffset, _config: GameConfig): void {
    const x = whirlwind?.x;
    const y = whirlwind?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const restante = 1 - (Date.now() - whirlwind.inicio) / Math.max(1, whirlwind.duracion);
    if (restante <= 0) return;
    // Quien lanza el torbellino pega un golpe y gira sobre sí mismo. Arrancar
    // es idempotente: se puede llamar en cada fotograma que dura el efecto.
    if (whirlwind.emisor) this.personajes3d.rigDe(whirlwind.emisor)?.torbellino();
    const pos = this.posicionDeEfecto(x, y, offset);
    const yBase = this.alturaEnCelda(y, x);
    const malla = this.efecto(
      whirlwind,
      () => ({
        geometria: new THREE.TorusGeometry(0.6, 0.08, 6, 20),
        material: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: restante }),
      }),
      pos.x,
      pos.z,
      yBase + 0.5,
      1,
    );
    if (malla) {
      malla.rotation.x = -Math.PI / 2;          // tumbado, barriendo el suelo
      malla.rotation.z += 0.35;                  // gira
      malla.scale.setScalar(0.6 + (1 - restante) * 1.1);  // se abre
      (malla.material as THREE.MeshBasicMaterial).opacity = Math.max(0, restante);
    }
  }

  dibujarRadar(radar: any, offset: CameraOffset, _config: GameConfig): void {
    const x = radar?.x;
    const y = radar?.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const pos = this.posicionDeEfecto(x, y, offset);
    const yBase = this.alturaEnCelda(y, x);
    const restante = 1 - (Date.now() - (radar.inicio ?? 0)) / Math.max(1, radar.duracion ?? 1000);
    const malla = this.efecto(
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
      yBase + 0.04,
      1,
    );
    if (malla) {
      malla.rotation.x = -Math.PI / 2;
      const avance = 1 - Math.max(0, Math.min(1, restante));
      malla.scale.setScalar(0.4 + avance * 5.5);
      (malla.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.max(0, restante);
    }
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
        this.personajes3d.liberar(entidad);
        this.alturasRig.delete(entidad);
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

    this.dibujarBrujula(config);
    this.hud.dibujarUI(game);
    if (this.personajes3dListos) this.personajes3d.actualizar(performance.now());

    // La linterna se coloca AQUI, no en `actualizarCamara`: alli la posicion
    // visual del heroe todavia es la del fotograma anterior y el charco de luz
    // se quedaba un paso atras (medido: 1,3 celdas andando). Con la posicion ya
    // actualizada, el charco nace donde esta el personaje.
    const heroe = this.entidadLocal;
    if (heroe) {
      this.linterna.position.set(heroe.visualColumna, this.alturaCamara + 1.6, heroe.visualFila);
    }
    this.webgl.render(this.escena, this.camara);
    this.hudCanvas.style.display = this.canvas.style.display === 'none' ? 'none' : 'block';
  }

  /** Barra de vida y burbuja de chat proyectadas sobre el canvas 2D. */
  private dibujarAdornosEntidad(entidad: IEntidadRPG, config: GameConfig): void {
    const registro = this.entidades.get(entidad);
    if (!registro) return;
    const punto = registro.sprite.position.clone();
    punto.y += this.alturasRig.get(entidad) ?? 1.25 * ANCHO_ENTIDAD * (entidad.escalaVisual ?? 1);
    punto.project(this.camara);
    if (punto.z > 1) return;
    const x = (punto.x * 0.5 + 0.5) * this.canvas.width;
    const y = (-punto.y * 0.5 + 0.5) * this.canvas.height;
    const offset = { colOffset: 0, filaOffset: 0 } as CameraOffset;
    // La barra del PROPIO jugador flotaba sobre su cabeza como una pastilla
    // verde suelta (su vida ya esta en el HUD). Las de los demas si se dibujan.
    if (entidad === this.entidadLocal) {
      if (debeRotular(entidad, true)) this.hud.dibujarEtiquetaNombre(entidad, x, y, config.TAMANO_CELDA);
      return;
    }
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
    if (debeRotular(entidad, entidad === this.entidadLocal)) {
      this.hud.dibujarEtiquetaNombre(entidad, x, y, config.TAMANO_CELDA);
    }
  }
}
