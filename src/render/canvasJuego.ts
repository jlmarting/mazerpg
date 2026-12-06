/**
 * Visibilidad conjunta del canvas del mundo y del overlay 2D del HUD.
 *
 * El HUD del modo 3D vive en un canvas aparte (transparente, encima del
 * WebGL). Cualquier sitio que mostrara/ocultara `#mazeCanvas` debe arrastrar
 * también `#hudCanvas`, o el HUD se queda congelado sobre el lobby.
 */
export const IDS_CANVAS_JUEGO = ['mazeCanvas', 'hudCanvas'] as const;

export function mostrarCanvasJuego(visible: boolean): void {
  for (const id of IDS_CANVAS_JUEGO) {
    const elemento = document.getElementById(id) as HTMLCanvasElement | null;
    if (!elemento) continue;
    // El overlay del HUD solo existe en modo 3D: en 2D se queda oculto.
    if (id === 'hudCanvas' && elemento.dataset.render3d !== '1') continue;
    elemento.style.display = visible ? 'block' : 'none';
  }
}
