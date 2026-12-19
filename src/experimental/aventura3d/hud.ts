/**
 * HUD de la aventura 3D: cronómetro, zona, avisos, carga, pausa y victoria.
 *
 * Vive fuera del canvas: son nodos DOM del propio `aventura3d.html`. El bucle
 * de juego solo llama a estos métodos; aquí no hay lógica de partida.
 */

import { formatearTiempo } from './estado';

export type FaseHud = 'cargando' | 'personalizando' | 'jugando' | 'pausa' | 'victoria';

export interface DatosVictoria {
  tiempoMs: number;
  recordMs: number | null;
  semilla: number;
  nuevoRecord: boolean;
}

export interface HudAventura {
  setFase(fase: FaseHud): void;
  setTiempo(ms: number): void;
  setZona(nombre: string): void;
  setReticula(visible: boolean): void;
  setAviso(texto: string | null): void;
  setCargando(progreso: number, texto?: string): void;
  mostrarVictoria(datos: DatosVictoria): void;
  ocultarVictoria(): void;
  setDebug(texto: string | null): void;
}

function porId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta el nodo #${id} en aventura3d.html`);
  return el as T;
}

export { formatearTiempo } from './estado';

export function crearHud(): HudAventura {
  const hud = porId('hud');
  const zona = porId('zona');
  const tiempo = porId('tiempo');
  const reticula = porId('reticula');
  const aviso = porId('aviso');
  const debug = porId('debug');
  const cargando = porId('cargando');
  const cargandoTexto = porId('cargando-texto');
  const cargandoBarra = porId('cargando-barra');
  const editor = porId('editor');
  const pausa = porId('pausa');
  const victoria = porId('victoria');
  const victoriaTiempo = porId('victoria-tiempo');
  const victoriaRecord = porId('victoria-record');
  const victoriaSemilla = porId('victoria-semilla');

  const paneles = { cargando, editor, pausa, victoria };
  const ocultarPaneles = (): void => {
    for (const panel of Object.values(paneles)) panel.classList.remove('visible');
  };

  let avisoTimer = 0;

  return {
    setFase(fase) {
      ocultarPaneles();
      hud.classList.toggle('visible', fase === 'jugando' || fase === 'pausa' || fase === 'victoria');
      if (fase === 'cargando') cargando.classList.add('visible');
      if (fase === 'personalizando') editor.classList.add('visible');
      if (fase === 'pausa') pausa.classList.add('visible');
      if (fase === 'victoria') victoria.classList.add('visible');
    },
    setTiempo(ms) {
      tiempo.textContent = formatearTiempo(ms);
    },
    setZona(nombre) {
      zona.textContent = nombre;
    },
    setReticula(visible) {
      reticula.hidden = !visible;
    },
    setAviso(texto) {
      if (avisoTimer) window.clearTimeout(avisoTimer);
      if (!texto) {
        aviso.classList.remove('visible');
        return;
      }
      aviso.textContent = texto;
      aviso.classList.add('visible');
      avisoTimer = window.setTimeout(() => aviso.classList.remove('visible'), 4200);
    },
    setCargando(progreso, texto) {
      const pct = Math.round(Math.min(1, Math.max(0, progreso)) * 100);
      cargandoBarra.style.width = `${pct}%`;
      if (texto) cargandoTexto.textContent = texto;
    },
    mostrarVictoria(datos) {
      victoriaTiempo.textContent = formatearTiempo(datos.tiempoMs);
      victoriaRecord.textContent = datos.nuevoRecord
        ? 'Nuevo récord personal'
        : datos.recordMs === null
          ? 'Primera partida cronometrada'
          : `Récord: ${formatearTiempo(datos.recordMs)}`;
      victoriaSemilla.textContent = `Semilla ${datos.semilla}`;
      ocultarPaneles();
      victoria.classList.add('visible');
      hud.classList.add('visible');
    },
    ocultarVictoria() {
      victoria.classList.remove('visible');
    },
    setDebug(texto) {
      debug.hidden = texto === null;
      debug.textContent = texto ?? '';
    },
  };
}
