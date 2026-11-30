# Editor in-game de avatar

Guía de uso del editor de retoque de sprite (ronda `20261130a`, propuesta
`20261011c`). El editor pinta **encima del frame base de la clase**; no sustituye
al editor de autoría (`artista.html`).

## Abrir el editor

1. Lobby → **CREAR PERSONAJE** o **EDITAR PERSONAJE**.
2. En el modal, junto a PIEZAS, pulsa **EDITAR SPRITE**.
3. El editor se abre a pantalla completa (o en columna en móvil).

## Herramientas

- **Lápiz** / **Borrador**: pintan el píxel con el color elegido o lo borran
  (transparente).
- **Cuentagotas**: toma el color de un píxel del lienzo.
- **Simetría**: replica el píxel en el eje horizontal.
- **Deshacer / Rehacer**: pila de 30 pasos.
- **Paleta**: 16 colores fijos; el índice 0 es transparente.

## Estados y frames

- Estados: `idle`, `walking`, `attacking`, `defending`, `fallen`.
- Cada estado tiene sus frames: guerrero 14 en total (1/3/6/1/3); explorador y
  mago 11 (1/3/3/1/3).
- **COPIAR AL ESTADO** replica el frame actual al resto del estado;
  **COPIAR A TODOS** lo replica a todos los frames. Después se puede retocar
  cada uno.
- **RESET FRAME / ESTADO / TODO** vacía el retoque (la clase sigue debajo).

## Guardar y límites

- El peso se muestra en vivo: **máximo 16 KB** por jugador. Si se supera, el
  editor avisa y no deja guardar hasta reducir píxeles.
- **GUARDAR SPRITE** aplica el retoque al avatar del modal; **CANCELAR** lo
  descarta.
- El sprite se guarda en la sesión (`mazeRPG_lastSession`) y en la ficha de
  Firestore; viaja en el handshake y lo ven los invitados según el opt-in.
- Los frames sin retoque usan la clase; si el dato llega corrupto o
  sobredimensionado, se descarta y se pinta la clase.

## Multijugador: opt-in, ocultar y reportar

- **OPCIONES → AVATARES: CLASE / PERSONALIZADOS**. Por defecto los avatares
  ajenos se ven como la clase.
- Al activarlo, los jugadores remotos con sprite custom se pintan con su
  retoque; el jugador local siempre ve el suyo.
- **VER CONEXIONES** muestra una fila por jugador con avatar custom:
  - **OCULTAR**: deja de pintar su retoque en este cliente (persistente).
  - **REPORTAR**: oculta y deja una constancia **local** (sin backend) en
    `localStorage`/consola.

## Formato y compatibilidad

- `AparienciaAvatar` v2 añade `sprite` (frames 32×32, paleta de 16 colores, RLE
  en base64, `version: 1`). v1 sigue siendo válida; v2 sin `sprite` equivale a v1.
- Clientes antiguos ignoran el campo; los nuevos sanean y hacen fallback.
- Reglas Firestore: `apariencia` sigue siendo un mapa permitido; no hay
  colección nueva.

## Verificación

```bash
npx tsc --noEmit
pnpm build
node scripts/test.mjs
node scripts/smoke_editor_avatar.mjs   # móvil 360×640, pintar/guardar/persistir
node scripts/smoke_avatar_mp.mjs       # overlay, opt-in, ocultar/reportar
SMOKE_PORT=4331 node scripts/smoke_firebase.mjs  # sprite v2 host→invitado
```
