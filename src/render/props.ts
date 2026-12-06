/**
 * Props del escenario 3D derivados de la celda (puro, testeable).
 *
 * La celda ya dice qué hay: cofre, salida, puerta, portal, mueble… y el tema
 * del nodo decide qué es un bloque no transitable (muro de piedra en mazmorra,
 * árbol o roca en campo/exterior).
 */
import type { Celda } from '../world/Celda';
import type { Ambiente } from '../world/ambiente';
import { hashCelda } from '../world/autotile';

export type TipoProp = 'cofre' | 'salida' | 'puerta' | 'portal' | 'arbol' | 'roca' | 'mueble' | 'fachada';

export interface Prop {
  tipo: TipoProp;
  fila: number;
  columna: number;
  /** Variación determinista (tamaño/forma). */
  variante: number;
  /** Nombre del mueble o tipo de fachada (`cama`, `tejado`, `puerta`…). */
  clase?: string;
  /** Cofre ya abierto. */
  abierto?: boolean;
}

/** Props que aporta una celda según su contenido y el tema del nodo. */
export function propsDeCelda(
  celda: Celda,
  fila: number,
  columna: number,
  ambiente: Ambiente,
): Prop[] {
  const props: Prop[] = [];
  const variante = hashCelda(fila + 31, columna + 17);

  if (celda.cofre) {
    props.push({ tipo: 'cofre', fila, columna, variante, abierto: celda.cofreAbierto });
  }
  if (celda.esSalida) {
    props.push({ tipo: 'salida', fila, columna, variante });
  }
  if (celda.esPortal) {
    props.push({ tipo: 'portal', fila, columna, variante });
  }
  if (celda.tipoEscenario === 'puerta') {
    props.push({ tipo: 'puerta', fila, columna, variante });
  }
  if (celda.mueble) {
    props.push({ tipo: 'mueble', fila, columna, variante, clase: celda.mueble });
  }
  if (celda.fachada !== 'ninguna') {
    props.push({ tipo: 'fachada', fila, columna, variante, clase: celda.fachada });
  }

  if (!celda.esTransitable && celda.tipoTerreno !== 'agua' && !celda.cofre && !celda.mueble && celda.fachada === 'ninguna') {
    if (ambiente === 'campo') {
      props.push({ tipo: 'arbol', fila, columna, variante });
    } else if (ambiente === 'exterior') {
      props.push({ tipo: variante > 0.45 ? 'roca' : 'arbol', fila, columna, variante });
    }
  }

  return props;
}

/** Recorre el nodo y devuelve todos sus props. */
export function propsDeNodo(
  celdas: Celda[][],
  filas: number,
  columnas: number,
  ambiente: Ambiente,
): Prop[] {
  const props: Prop[] = [];
  for (let fila = 0; fila < filas; fila++) {
    const filaCeldas = celdas[fila];
    if (!filaCeldas) continue;
    for (let columna = 0; columna < columnas; columna++) {
      const celda = filaCeldas[columna];
      if (!celda) continue;
      props.push(...propsDeCelda(celda, fila, columna, ambiente));
    }
  }
  return props;
}
