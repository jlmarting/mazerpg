# Aventura 3D — experimento en primera/tercera persona

Página **aislada** del juego principal: `aventura3d.html`. Vive en la rama
`experimental/aventura3d` y no toca `main.ts`, el renderer cenital, el
multijugador ni el mundo persistente.

## Qué es

Un laberinto 3D procedural que se recorre con el teclado y el ratón:

- **Laberinto perfecto** (sin bucles, un único camino) generado por semilla.
- **Avatar customizable** antes de entrar: clase, equipo por ranuras y tintes.
- **Primera y tercera persona** alternables con `V`, con colisión de cámara.
- **Cuatro zonas** visuales (cripta, forja, cloaca, biblioteca) con materiales,
  niebla, luces y props propios.
- **Cronómetro** de entrada a salida, pausa y récord local por tamaño.

## Cómo arrancar

```bash
npm run dev
# abrir http://localhost:5173/aventura3d.html
```

Para producción:

```bash
npm run build
npm run preview
# abrir http://localhost:4173/aventura3d.html
```

## Controles

| Tecla | Acción |
|---|---|
| `W A S D` / flechas | Moverse |
| `Shift` | Correr (2,2 celdas/s; andar 1,1) |
| Ratón (clic para capturar) | Mirar |
| `V` | Alternar primera / tercera persona |
| Rueda | En tercera persona: lejos (2,2), medio (1,1) y nariz (0,06) |
| `Esc` | Pausa (el cronómetro se detiene) |
| `R` | Reiniciar con la misma semilla |

En la pantalla de avatar, arrastra sobre la escena para girarlo.

## URL

| Parámetro | Efecto |
|---|---|
| `seed=1234` | Semilla del laberinto (determinista) |
| `size=15|19|23` | Tamaño de la rejilla (impar, 15 por defecto) |
| `cam=tercera` | Arranca en tercera persona |
| `debug=1` | Panel de FPS, draw calls, posición y fase |

## Arquitectura

| Fichero | Responsabilidad |
|---|---|
| `src/experimental/aventura3d/main.ts` | Arranque, fases, bucle y transiciones |
| `laberinto.ts` | Generación perfecta, entrada/salida, BFS y zonas |
| `escena.ts` | Suelo, muros, techos, props, luces y niebla por zona |
| `zonas.ts` | Identidad visual y colocación determinista de props |
| `jugador.ts` | Movimiento, aceleración y colisión círculo/AABB |
| `camara.ts` | 1ª/3ª persona, DDA y spring arm |
| `entrada.ts` | Teclado, ratón y pointer lock |
| `avatar.ts` / `editorAvatar.ts` | Adaptador del avatar 3D y panel previo |
| `estado.ts` | Cronómetro, récord y opciones de URL |
| `mapa.ts` | Mapa 2D de la partida terminada |

## Qué reutiliza

- `Celda`, `mulberry32` y `eliminarMurosEntre` del dominio existente.
- `construirSuelo` y `construirMuros` del 3D cenital.
- `crearAlbedoLadrillo`, `crearAlbedoPiedraLisa` y `crearNormalLadrillo`.
- El runtime, contrato y GLB del taller de personajes (`mazerpg-lab`),
  vendorizados desde el tag `personajes-3d-2026-12-12` en `src/render/` y
  `public/modelos/`.

## Límites declarados

- **Escritorio** con teclado y ratón; no hay controles táctiles.
- **Sin multijugador, enemigos, cofres ni sonido.**
- La **tercera persona** es estrecha: los pasillos miden una celda y la cámara
  se pega al muro cuando no cabe. El nivel **lejos** solo enseña el personaje
  entero en pasillos rectos con sitio detrás; el **medio** es cintura arriba y
  el **nariz** es casi primera persona. En primera persona y en nariz se dibuja
  el **cuerpo real** del avatar con la cabeza oculta (la cámara está dentro); no
  hay manos postizas: el torso y los brazos se ven al mirar abajo. La cámara se
  acota al techo (1,18) y nunca entra en la roca.
- El realismo es **ligero**: proporciones humanas, PBR sencillo, luces y niebla;
  no es fotorrealismo.
- El mapa solo se muestra al terminar la partida.

## Pruebas

- Specs unitarias en `src/experimental/aventura3d/*.helpers.spec.ts`.
- Humo headless: `node scripts/smoke_aventura3d.mjs` (requiere `dist/` construido).
  Resuelve el navegador en este orden: `SMOKE_BROWSER`, Chromium de Playwright,
  Brave y Chromium del sistema. Para forzarlo:

  ```bash
  SMOKE_BROWSER=/opt/brave.com/brave/brave node scripts/smoke_aventura3d.mjs
  ```

- Un solo spec, sin toda la suite:

  ```bash
  npm run test:spec src/experimental/aventura3d/estado.helpers.spec.ts
  ```
- El humo valida carga, avatar, entrada, movimiento, cambio de cámara,
  cronómetro, victoria, parada del reloj y mapa final.
