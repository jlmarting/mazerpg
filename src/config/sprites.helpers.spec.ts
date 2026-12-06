/**
 * Guardas del contrato de sprites (sprites.json ↔ SpriteManager).
 *
 * Nacen de un bug real: los 6 `defending` de jugadores apuntaban a un rect
 * vacío de la lámina, así que al recibir daño el personaje desaparecía 500 ms
 * (`recibirDano` pone `defending`): el SpriteManager sí tenía la clave, pero la
 * imagen era transparente y no saltaba el fallback geométrico.
 *
 * Reglas que se comprueban aquí:
 *  1. Todo estado con arte propio está registrado con clave base.
 *  2. `defending` o tiene pose propia registrada, o se resuelve a `idle` por la
 *     cadena de fallback; nunca queda sin nada que dibujar.
 *  3. Ningún estado de jugador comparte rect con otro: es la firma del
 *     placeholder copiado, que es como se colaron los rects vacíos.
 *     (En NPC la duplicación es intencionada — están congelados en un frame.)
 *
 * Que el rect tenga píxeles de verdad no se puede saber aquí (no hay
 * decodificador de PNG en el bundle de specs): eso lo cubre
 * `scripts/verificar_sprites.py` sobre las láminas.
 */
import { inicializarSpritesheets, SpriteConfig } from '../core/SpriteConfig';
import { resolverClaveSprite } from '../render/entidadVisual';
import { APARIENCIA_DEFECTO } from '../config/apariencia';
import type { IEntidadRPG } from '../types';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) {
    throw new Error(`FALLO: ${mensaje}`);
  }
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** SpriteManager mínimo: registra claves y permite preguntar si existen. */
function spriteManagerFalso() {
  const registro = new Map<string, { imagen: string; rect: Rect }>();
  return {
    registro,
    definirSprite(clave: string, imagen: string, x: number, y: number, w: number, h: number) {
      registro.set(clave, { imagen, rect: { x, y, w, h } });
    },
    tieneImagen(_imagen: string) {
      return true;
    },
    tiene: (clave: string) => registro.has(clave),
  };
}

const sm = spriteManagerFalso();
inicializarSpritesheets(sm);

const CLASES = ['guerrero', 'explorador', 'mago'];
const ESTADOS_CON_ARTE = ['idle', 'walking', 'attacking', 'fallen'];

// 1. Todo estado con arte propio queda registrado (clave base y frame 0).
for (const prefijo of ['player', 'player_f']) {
  for (const clase of CLASES) {
    for (const estado of ESTADOS_CON_ARTE) {
      assert(sm.tiene(`${prefijo}_${clase}_${estado}`), `${prefijo}_${clase}_${estado} está registrado`);
      assert(sm.tiene(`${prefijo}_${clase}_${estado}_0`), `${prefijo}_${clase}_${estado}_0 está registrado`);
    }
  }
}

// 2. `defending` solo admite dos situaciones válidas: tener arte propio
//    (registrado y distinto del resto de estados) o no tener frames y caer a
//    idle por la cadena de fallback. Lo que nunca vale es un rect registrado
//    sobre una zona vacía de la lámina: eso se comprueba con píxeles en
//    `scripts/verificar_sprites.py`, porque aquí no hay decodificador de PNG.
assert(
  !sm.tiene('player_guerrero_defending') || sm.tiene('player_guerrero_defending_0'),
  'player_guerrero_defending, si existe, tiene frame 0 registrado',
);

function jugador(clase: string, genero: 'm' | 'f', estadoActual: string): IEntidadRPG {
  return {
    fila: 0,
    columna: 0,
    visualFila: 0,
    visualColumna: 0,
    estadoActual,
    frameActual: 0,
    estaVivo: true,
    clase,
    apariencia: { ...APARIENCIA_DEFECTO[clase], genero },
  } as unknown as IEntidadRPG;
}

for (const clase of CLASES) {
  for (const genero of ['m', 'f'] as const) {
    const prefijo = genero === 'f' ? 'player_f' : 'player';
    const visual = resolverClaveSprite(jugador(clase, genero, 'defending'), sm.tiene);
    const conArte = sm.tiene(`${prefijo}_${clase}_defending_0`);
    const esperado = conArte ? `${prefijo}_${clase}_defending_0` : `${prefijo}_${clase}_idle`;
    assert(
      visual.clave === esperado,
      `${prefijo}_${clase} defendiendo se dibuja con ${esperado} (${conArte ? 'pose propia' : 'fallback a idle'})`,
    );
    assert(visual.clave !== null, `${prefijo}_${clase} defendiendo nunca queda sin nada que dibujar`);
  }
}

// 3. Ningún estado de jugador reutiliza el rect de otro (firma de placeholder).
for (const categoria of ['jugadores', 'jugadoras'] as const) {
  const mapeo = (SpriteConfig.mapeo as Record<string, any>)[categoria];
  for (const clase of CLASES) {
    const estados = mapeo?.[clase];
    assert(!!estados, `${categoria}/${clase} existe en sprites.json`);
    const vistos = new Map<string, string>();
    for (const [estado, info] of Object.entries(estados as Record<string, any>)) {
      const puntos: Rect[] = info.puntos ?? [];
      assert(puntos.length > 0, `${categoria}/${clase}/${estado} declara al menos un rect`);
      for (const p of puntos) {
        assert(p.w > 0 && p.h > 0, `${categoria}/${clase}/${estado} tiene rect con tamaño`);
        const firma = `${p.x},${p.y},${p.w},${p.h}`;
        const previo = vistos.get(firma);
        assert(
          previo === undefined,
          `${categoria}/${clase}/${estado} no repite el rect de ${previo ?? '—'} (${firma})`,
        );
        vistos.set(firma, estado);
      }
    }
  }
}

console.log(`sprites.helpers: ${ok}/${total} comprobaciones pasan`);
