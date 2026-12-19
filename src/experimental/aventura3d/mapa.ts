/**
 * Mapa 2D de la partida terminada: laberinto, zonas, ruta recorrida,
 * entrada y salida. Se dibuja en un canvas del panel de victoria y nunca
 * durante la partida (sería una ayuda injusta).
 */
import type { Laberinto } from './laberinto';
import { ESTILOS } from './zonas';

export interface PasoRuta {
  fila: number;
  columna: number;
}

function colorHex(valor: number): string {
  return `#${valor.toString(16).padStart(6, '0')}`;
}

export function dibujarMapa(
  lienzo: HTMLCanvasElement,
  lab: Laberinto,
  ruta: readonly PasoRuta[],
): void {
  const ctx = lienzo.getContext('2d');
  if (!ctx) return;

  const lado = Math.max(4, Math.floor(Math.min(lienzo.width, lienzo.height) / Math.max(lab.filas, lab.columnas)));
  const ancho = lado * lab.columnas;
  const alto = lado * lab.filas;
  lienzo.width = ancho;
  lienzo.height = alto;

  ctx.fillStyle = '#0b0d10';
  ctx.fillRect(0, 0, ancho, alto);

  for (let f = 0; f < lab.filas; f++) {
    for (let c = 0; c < lab.columnas; c++) {
      const celda = lab.celdas[f][c];
      if (celda.esTransitable) {
        ctx.fillStyle = colorHex(ESTILOS[lab.zonas[f][c]].suelo.color);
        ctx.fillRect(c * lado, f * lado, lado, lado);
      } else {
        ctx.fillStyle = '#20242b';
        ctx.fillRect(c * lado, f * lado, lado, lado);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(c * lado + 0.5, f * lado + 0.5, lado - 1, lado - 1);
      }
    }
  }

  if (ruta.length > 1) {
    ctx.strokeStyle = 'rgba(217, 178, 95, 0.9)';
    ctx.lineWidth = Math.max(2, lado * 0.22);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ruta.forEach((paso, i) => {
      const x = paso.columna * lado + lado / 2;
      const y = paso.fila * lado + lado / 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  const marcar = (fila: number, columna: number, color: string, radio: number): void => {
    ctx.beginPath();
    ctx.arc(columna * lado + lado / 2, fila * lado + lado / 2, radio, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };

  marcar(lab.entrada.fila, lab.entrada.columna, '#7fd0ff', lado * 0.3);
  marcar(lab.salida.fila, lab.salida.columna, '#ffd166', lado * 0.36);
  const ultimo = ruta[ruta.length - 1];
  if (ultimo) marcar(ultimo.fila, ultimo.columna, '#f4efe4', lado * 0.22);
}
