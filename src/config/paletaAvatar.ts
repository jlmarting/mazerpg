/**
 * Paleta fija del editor de avatar (16 colores).
 *
 * Índice 0 = transparente (no se pinta). Índices 1–15 = colores fijos del
 * proyecto; se comparten entre editor y render, así que no viajan en el dato.
 */
export const PALETA_AVATAR: readonly string[] = [
  'transparent',
  '#1a1a1a', // negro
  '#d7cfc0', // gris claro / tela
  '#f2c9a0', // piel clara
  '#d9a066', // piel media
  '#a0663a', // piel oscura
  '#4a301a', // pelo castaño
  '#5a2220', // pelo rojizo
  '#d9d9d9', // blanco / pelo cano
  '#143c1e', // verde
  '#2d1455', // violeta
  '#525b74', // azul acero
  '#7a1f1f', // rojo
  '#8b5a2b', // cuero
  '#cdcde1', // metal claro
  '#3a5a7a', // azul oscuro
];

export const PALETA_AVATAR_TAM = PALETA_AVATAR.length;
