/**
 * Entrada de la aventura: teclado, ratón con pointer lock y eventos de sesión.
 *
 * El estado de las teclas es consultable en cualquier momento; el delta del
 * ratón se acumula y se consume una vez por fotograma.
 */
import type { EntradaJugador } from './jugador';

type Accion = 'camara' | 'pausa' | 'reiniciar';

export interface OpcionesEntrada {
  sensibilidad?: number;
  invertirY?: boolean;
}

export class ControlEntrada {
  private teclas = new Set<string>();
  private deltaX = 0;
  private deltaY = 0;
  private bloqueado = false;
  private acciones = new Map<Accion, Set<() => void>>();
  private alZoom = new Set<(delta: number) => void>();
  private alCambiarBloqueo = new Set<(bloqueado: boolean) => void>();
  private quitar: Array<() => void> = [];

  sensibilidad: number;
  invertirY: boolean;

  constructor(
    private readonly lienzo: HTMLElement,
    opciones: OpcionesEntrada = {},
  ) {
    this.sensibilidad = opciones.sensibilidad ?? 1;
    this.invertirY = opciones.invertirY ?? false;

    const escuchar = (
      destino: EventTarget,
      evento: string,
      manejador: (e: any) => void,
    ): void => {
      destino.addEventListener(evento, manejador);
      this.quitar.push(() => destino.removeEventListener(evento, manejador));
    };

    escuchar(window, 'keydown', (e) => {
      if (e.repeat) return;
      this.teclas.add(e.code);
      if (e.code === 'KeyV') this.emitir('camara');
      if (e.code === 'Escape') this.emitir('pausa');
      if (e.code === 'KeyR') this.emitir('reiniciar');
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
    });

    escuchar(window, 'keyup', (e) => {
      this.teclas.delete(e.code);
    });

    escuchar(window, 'blur', () => {
      this.teclas.clear();
    });

    escuchar(document, 'mousemove', (e) => {
      if (!this.bloqueado) return;
      this.deltaX += e.movementX;
      this.deltaY += e.movementY;
    });

    escuchar(document, 'pointerlockchange', () => {
      const bloqueado = document.pointerLockElement === this.lienzo;
      if (bloqueado === this.bloqueado) return;
      this.bloqueado = bloqueado;
      for (const cb of this.alCambiarBloqueo) cb(bloqueado);
    });

    escuchar(document, 'pointerlockerror', () => {
      // El navegador rechazó la captura (p. ej. sin gesto de usuario o en
      // headless): no es una pérdida de control, así que no se avisa de
      // bloqueo perdido. El jugador puede reintentar con un clic.
      this.bloqueado = false;
    });

    const alPulsar = (): void => {
      if (!this.bloqueado) this.solicitarBloqueo();
    };
    this.lienzo.addEventListener('click', alPulsar);
    this.quitar.push(() => this.lienzo.removeEventListener('click', alPulsar));

    escuchar(document, 'contextmenu', (e) => {
      if (this.bloqueado) e.preventDefault();
    });

    const alRueda = (e: WheelEvent): void => {
      e.preventDefault();
      for (const cb of this.alZoom) cb(e.deltaY);
    };
    this.lienzo.addEventListener('wheel', alRueda, { passive: false });
    this.quitar.push(() => this.lienzo.removeEventListener('wheel', alRueda));
  }

  onAccion(accion: Accion, cb: () => void): void {
    if (!this.acciones.has(accion)) this.acciones.set(accion, new Set());
    this.acciones.get(accion)!.add(cb);
  }

  onBloqueo(cb: (bloqueado: boolean) => void): void {
    this.alCambiarBloqueo.add(cb);
  }

  onZoom(cb: (delta: number) => void): void {
    this.alZoom.add(cb);
  }

  entrada(): EntradaJugador {
    const t = this.teclas;
    return {
      adelante: t.has('KeyW') || t.has('ArrowUp'),
      atras: t.has('KeyS') || t.has('ArrowDown'),
      izquierda: t.has('KeyA') || t.has('ArrowLeft'),
      derecha: t.has('KeyD') || t.has('ArrowRight'),
      correr: t.has('ShiftLeft') || t.has('ShiftRight'),
    };
  }

  consumirRaton(): { dx: number; dy: number } {
    const delta = { dx: this.deltaX, dy: this.deltaY };
    this.deltaX = 0;
    this.deltaY = 0;
    return delta;
  }

  solicitarBloqueo(): void {
    if (this.bloqueado) return;
    const solicitud = this.lienzo.requestPointerLock?.();
    if (solicitud && typeof (solicitud as Promise<void>).catch === 'function') {
      (solicitud as Promise<void>).catch(() => undefined);
    }
  }

  liberarBloqueo(): void {
    if (document.pointerLockElement === this.lienzo) document.exitPointerLock();
  }

  get estaBloqueado(): boolean {
    return this.bloqueado;
  }

  private emitir(accion: Accion): void {
    for (const cb of this.acciones.get(accion) ?? []) cb();
  }

  disponer(): void {
    for (const quitar of this.quitar) quitar();
    this.quitar = [];
    this.acciones.clear();
    this.alZoom.clear();
    this.alCambiarBloqueo.clear();
    this.teclas.clear();
  }
}
