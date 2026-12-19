# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Aventura 3D — cámara y ritmo**: tercera persona con tres distancias de rueda (lejos 2,2, medio 1,1 y nariz 0,06), altura acotada al techo (1,18) y **cuerpo real sin cabeza** en primera persona y en el nivel nariz (sin manos postizas); marcha a 1,1 celdas/s y carrera a 2,2 (el doble). Cámara 28/28, suite 79/79 y smoke 17/17.

### Fixed
- **Aventura 3D — segunda tanda del contraste (H3/H5/H8)**: la salida es la celda más lejana por BFS con túnel recto al borde (el árbol se conserva) y el umbral es el 60 % del diámetro real; tras 24 intentos se devuelve el mejor con aviso. Tests de conectividad, luces ≤8, `disposar`, 15 ranuras, pausa/reanudación y FPS mínimo 5 en software. Pilares adosados a la cara abierta, barril reducido y pool de 7 + salida = 8 luces. Laberinto 36/36, escena 17/17, smoke 17/17.
- **Aventura 3D — contraste (H1/H2/H4)**: la cámara de 3ª persona se acota por el choque real (antes el mínimo fijo de 0,55 la metía dentro de la roca en pasillos de una celda); el avatar libera los protos fusionados al cambiar (`liberarProto` + `Personajes3D.dispose()`), y `ganar()` protege `window.localStorage` con `try`. Cámara 18/18, avatar 33/33, suite 79/79 y smoke 16/16.
- **El mundo compacto cabía mal en 64 KB (MP)**: con dos casas y dos parcelas el mensaje `mundo` pesaba 86 KB (las parcelas 50×50 eran el 66 %) y el host caía al mensaje `mapa`, dejando al invitado sin nodos vecinos al cruzar costuras. El compacto ya no envía los nodos personales que no son el activo (el invitado los recibe al pisarlos; su propia casa la aporta desde su almacenamiento local) y baja a **25,5 KB**. `smoke_costura_mp` vuelve a verde y el smoke ahora afirma `bytes ≤ 64 KB` y «como máximo un personal».
- **El invitado no podía entrar en su casa (MP HTTP)** (ronda `20261206g`): al cruzar su portal, `GestorMundo.materializarDestino` intentaba generar la casa con el generador del espejo del invitado (`remoto`) y lanzaba `Generador desconocido: remoto`; el `catch` caía al portal clásico y el invitado se quedaba en la raíz. `atravesar` acepta ahora el nodo que entrega el llamador (su casa local, reetiquetada al id del conector) y no inventa destinos con generadores espejo. El mensaje `mapa` viaja con `ownerId`, así el invitado sabe que una casa ajena es de solo lectura. `registrarConector` deja de ensuciar la consola con conectores cuyo origen aún no existe. `smoke_housing_mp` en verde (entra en la suya, edita, visita la del host sin editar y vuelve).

### Changed
- **Tamaño de las entidades en 3D**: el billboard pasa del 100 % de la celda al **60 %** (`0,6 × 0,75`), con sombra y adornos proporcionales, para que el personaje no llene el ancho del pasillo (ronda `20261206h`; validado por el mando).

### Added
- **Aventura 3D en primera/tercera persona (experimento)**: entrada aislada `aventura3d.html` con laberinto perfecto por semilla (15×15 por defecto), avatar 3D customizable antes de entrar (runtime y GLB del taller vendorizados desde `personajes-3d-2026-12-12`), cámaras 1ª/3ª con colisión de cámara, cuatro zonas visuales (cripta, forja, cloaca, biblioteca) con techos, props y un pool de 8 luces, y cronómetro de entrada a salida con pausa, récord local y mapa final. No toca `main.ts` ni el juego cenital. 79/79 specs de la rama y `smoke_aventura3d.mjs` 16/16. Detalle en `docs/aventura3d.md`.
- **Modo de vista 3D cenital (experimental, F0+F1)**: capa de render alternativa en three.js conmutable con el 2D (`?render=3d`, ajuste `mazerpg.render` o menú OPCIONES → VISTA). El suelo reutiliza el cache 2D del nodo como textura (8–16 px/celda), los muros se extruyen de las celdas no transitables en una sola malla por nodo, las entidades son billboards con los sprites actuales, la niebla se reutiliza como plano por celda y el HUD se dibuja en un canvas 2D superpuesto. Cámara fija norte-arriba con zoom; el jugador local se dibuja por encima de los muros. El modo 2D sigue siendo el de por defecto y no cambia. `smoke_3d.mjs` (11 asserts) y suite 63/63.
- **3D L1+L2: escenario volumétrico y cámara libre** (rama `feature/3d-l1-l2`): suelo con **geometría por celda** (UVs de la textura del nodo, recibe luz y sombra), **props 3D** (cofres, salida, portales, puertas y árboles/rocas en campo/exterior), luces (ambiental + direccional + linterna del jugador) y **sombras reales** (`PCFSoftShadowMap`, escritorio; móvil blob). Cámara **orbital** (botón derecho/dos dedos, rueda/pinza, Q/E/R, pitch 32–72°), brújula en el HUD y tap corregido por el giro. La niebla oscurece también los props. Suite 66/66 y `smoke_3d` 11 PASS.
- **Materiales y arquitectura procedural en 3D** (ronda `20261206d`): albedo de ladrillo procedural con **normal map derivado del campo de altura**, `MeshStandardMaterial` con AO por vértice, **paletas de piedra por zona** (12×12 celdas, deterministas por semilla), **desniveles visuales** con niebla por vértice (el suelo sube/baja y las entidades le siguen) y **arquitectura procedural** (pilares en esquinas, arcos en pasillos y antorchas con 4 luces dinámicas). Topología de muros por superficies (lados solo donde tocan suelo, tapa continua con UVs al mundo). Suite 69/69 y `smoke_3d` en verde.
- **F4 del 3D: multijugador y streaming** (ronda `20261206e`): `planDeNodo` decide qué se construye por nivel (`activo/hot/lod/cold`) fuera del renderer y con spec propia (70/71 specs nuevas); la niebla se **hornea** en `hot` en vez de recalcularse para todos los nodos; `renderer.estadisticas()` expone nodos, texturas (MB), triángulos y draw calls contra el presupuesto de `spec-01` §8; los **nombres de jugadores remotos** se proyectan sobre el HUD en 3D; nuevo `smoke_3d_mp.mjs` (host + invitado en `?render=3d`: se ven como billboards, posición coherente, tema `casa` del host y presupuesto del invitado).
- **F5 del 3D: la casa** (ronda `20261206f`): **muros de yeso** en casa (el ladrillo queda para la mazmorra) con `estiloDeMuros` como única fuente de verdad; **muebles con volumen** (cama, mesa, silla, estante y chimenea) emitidos como props y fusionados en las mallas del nodo; **fachada construida** en la parcela (muro con zócalo, tejado a dos aguas y puerta con marco, hoja, tirador y dintel). Nuevo `smoke_3d_casa.mjs` (recorrido mazmorra→casa→parcela: 9–11 muebles, yeso, 144 props de fachada y presupuesto). Sin dominio nuevo: se leen `celda.mueble` y `celda.fachada`, que ya existían.

### Changed
- **`smoke_3d.mjs`** exige ahora presupuesto (`drawCalls`/triángulos/texturas) y niveles: nodos vivos = `hot+lod`, niebla `viva` en el activo, `bake` en `hot`, `ninguna` en `lod` y suelo plano en `lod`; cruza una costura antes de medir para ejercitar niveles reales.

- **Arranque en HTTP sin sala**: `admitirCandidatos()` pedía `GET /partidas/null/guests` antes de crear la partida (404 en consola). Ahora sale sin petición si no hay `idPartidaActual`.

## [1.9.0] - 2026-11-30


### Added
- **Editor in-game de avatar v2** (propuesta `20261011c`, ronda `20261130a`): retoque por clase sobre el frame base en los 5 estados, paleta fija de 16 colores + RLE, límite 16 KB, propagación de frames, undo/redo, preview animado, persistencia sesión/Firestore y MP con opt-in, ocultar y reporte local. Guía en `docs/editor-avatar.md`.
- **App Check preparado (monitor cuando haya clave)**: provider **reCAPTCHA Enterprise** (Google Cloud Fraud Defense), clave por `FIREBASE_APPCHECK_SITE_KEY` (CI) o `config.txt` (local), debug token solo en local y no-op sin clave. Runbook en `docs/app-check.md`.
- **Arnés de reglas Firestore** (`npm run test:rules`, 19 casos allow/deny) sobre el emulador, sin autenticación.

### Changed
- **Bump `1.8.0 → 1.9.0`**: editor in-game de avatar, reglas de Firestore endurecidas y App Check preparado (inactivo sin clave).
- **`AparienciaAvatar` v2** con `sprite` opcional (32×32, 16 colores, RLE): el `AvatarCompositor` pinta el retoque encima de la base tineada y el handshake/ficha lo transportan saneado; v1 sigue siendo válida.
- **App Check usa `ReCaptchaEnterpriseProvider`**: reCAPTCHA Classic (v3) está obsoleto y Google lo sustituye por Google Cloud Fraud Defense (reCAPTCHA Enterprise). Sin clave configurada sigue siendo no-op.
- **Reglas de Firestore endurecidas**: allowlists por colección (`partidas`, `jugadores`, `conexiones` + ICE, `mundos` + `deltas`), ids validados por patrón y subcolecciones no declaradas denegadas.

## [1.8.0] - 2026-11-29

### Changed
- **Parcela exterior v2** (ronda `20261129b`, `spec-03`/`plan-04`, ampliación declarada del mando): isla **50×50** con costa irregular (radio estrellado con armónicos) y **playa** (`arena`); **casa espejo** tallada sobre la parcela (`Celda.fachada`: muro/tejado/puerta) cuya puerta abre el **mismo nodo `casa-{ownerId}`**; el portal casa→isla aterriza en el frente de la puerta, la puerta es el único camino de vuelta y el interior recibe desde la isla en una segunda celda libre. `isla` v1 sigue disponible; la parcela pasa a `parcela-v2-{ownerId}` (los deltas v1 quedan inertes). Render: **mar continuo** en celdas virtuales fuera del nodo (sin costura ni borde), fachada procedimental y **sin niebla ni viñeta** en `exterior`. Suite 54/54 y `smoke_parcela` ampliado (tamaño, playa, casa, puerta y mar).
- **Costa con playas y acantilados** (`plan-05`): la orla deja de ser arena uniforme. Un **bioma costero** por ángulo (armónicos `h₂`/`h₅` con fases de la semilla) reparte la costa en tramos de **playa** (`arena` transitable, orla conectada al mar) y de **acantilado** (terreno nuevo `roca`, no transitable, con estratos y sombra de desnivel), con al menos dos tramos de cada uno. La arena se pinta como arena (antes caía al césped) y la roca como pizarra (antes caía a la arboleda de muros). El camino no pisa la roca.


### Added
- **Parcela exterior del housing** (propuesta `20261010a`, ronda `20261129b`): sistema de terreno por celda (`agua`, `cesped`, `camino`, `tierra`) persistido con la sección `|T` de la serialización v2 y el delta `decor.tipoTerreno`; generador **`isla` v1** (anillo de agua, césped, caminos en cruz, árboles dispersos y una única componente transitable, sin enemigos) y tema de render **`exterior`** procedimental derivado de `tipo` + `gen` (`ambienteDeNodo`). El nodo `parcela-{ownerId}` cuelga de la casa por dos portales (ida/vuelta) y sus deltas se espejan como los de la casa; el invitado que visita la casa del host ve su misma parcela en solo lectura.

## [1.7.1] - 2026-11-29

- **Rects del guerrero en `sprites.json`**: el redibujo de `players.png`/`hero_custom.png` en `c167f7d` dejó el mapeo apuntando a coordenadas viejas y cortaba pies y borde derecho de `idle`/`walking` (m y f). Recalculados por bbox del sprite, 32×32, sin invadir al vecino; diff mínimo (8 rects).

## [1.7.0] - 2026-11-29

### Added
- **T3 — modo pieza en el editor de arte** (ronda `20261016a`, plan-02): pintar una pieza sobre el **fantasma del frame base** (atenuado, referencia de alineación que no se exporta), capturar frames por `frameKey` (`clase_genero_estado_idx`) y exportar **atlas `pieces_v2.png` + `piezas_v2.json`** con el contrato v2: `version: 2`, anclas implícitas `(0,0,32,32)` y rects derivados de la posición en el atlas. El export **valida el contrato antes de descargar**: rects dentro del atlas y de 32×32, `frameKey` existentes en `sprites.json`, ranuras válidas, frames con rect y tonos dentro de la paleta del proyecto. Núcleo puro `planificarAtlasPiezas` / `validarContratoPiezas` / `frameKeysConocidos` (specs `piezasContrato` y `piezasV2`; suite 51/51) y **consumo compatible en el juego**: `combinarTablas` fusiona v1 + v2 (las variantes v2 ganan por clave, anclas sintetizadas por frameKey) y `registrarPiezasV2` solo registra el atlas si `pieces_v2` está en los recursos del sprites.json — sin atlas integrado el juego sigue con las piezas v1 intactas. `smoke_artista` pasa de 15 a **21/21** (fantasma visible, captura de frame y export con contrato en verde). El **primer export validado por el mando** queda integrado: `public/sprites/pieces_v2.png`, `src/config/piezas_v2.json` y el recurso `pieces_v2` en `sprites.json`.
- **Smoke de reanudación de canal en 3 modos** (`scripts/smoke_reconexion.mjs`, 25 PASS): host+invitado reales por CDP en HTTP, Firebase y manual; escenario *zombi* (canal vivo, snapshots mudos) y *transporte muerto* (pc cerrado), comprobando aviso, botón, fallback del modo, canal nuevo, snapshots frescos y mundo 80×80 intacto.

### Changed
- **Bump `1.6.0 → 1.7.0`** (menor): editor de arte con modo pieza (`pieces_v2`) y reconexión robusta en los tres modos.

- **REANUDAR CANAL en los tres modos**: el botón solo actuaba sobre el canal Firebase (en HTTP/manual terminaba en «Reconexión fallida»). Ahora resuelve el canal del modo (`networkHttp`/`network`), tiene candado `reconectando` y re-negocia por el camino de cada modo; en manual pide NUEVA OFERTA al host y el invitado vuelve solo a la partida al conectar.
- **ICE restart sin ruta de señalización**: con el canal abierto ya no queda signaling (y en Firebase `restartIce` tumbaba el canal vivo). Solo se intentan los 3 `restartIce()` con transporte roto y ruta disponible; si el transporte está sano o no hay ruta, se re-negocia directamente.
- **Aviso de canal silencioso**: el watcher pisaba `_ultimoSnapshotMs`, así que el botón se auto-ocultaba 2 s después de aparecer. El aviso usa ahora su propio anti-spam y el botón solo se oculta cuando vuelven snapshots reales.
- **Carreras de reconexión con la elección de host**: el cierre deliberado de un canal no dispara elección ni limpia el listener del canal nuevo; un cierre <5 s tras abrir no fuerza el lease del host (evita que un invitado reclame el host por un reemplazo de canal); `reconectarANuevoHost` no re-negocia encima de un canal recién abierto.
- **Registro del invitado tras reconectar (HTTP/Firebase)**: el host borraba el registro/doc al cerrarse el canal viejo y el invitado quedaba fuera de la sala; ahora se re-registra (HTTP) o re-publica el doc (Firebase, `merge`) hasta que abre el canal nuevo.

## [1.6.0] - 2026-11-15

### Added
- **Housing por jugador (A2-A4)**: el host siembra una casa por jugador al admitirlo (`casa-{idLocal}`, `ownerId` propio, portal en una celda libre de la raíz), con `casasEspejo` multi-casa y `HousingLocal.crearPortalPara(ownerId)`; visitar una casa ajena es solo lectura (`puedeEditarNodo`) con aviso «solo visita»; las casas se persisten en `partidas/{pid}/mundos` y se restauran al arrancar el host; `smoke_housing_mp` cubre casa propia, visita ajena y vuelta al mundo. v1: el invitado arranca en el mundo del host (su casa se visita por el portal) hasta que los mensajes MP lleven `nodoId`.
- **MCP `salir_casa`**: el agente sale de su casa por el portal de vuelta (10 herramientas).
- **Jugador agéntico v1 (MCP)** (`621d4e1` + `741fa95` + `f8de051`): un agente externo (p. ej. Hermes) habita el mundo como un cliente real — instrumentación opt-in `?agent=1` con snapshot v1 de solo lectura (`src/agent/`), eventos de combate/botín en ring buffer, mapa completo en bitmasks para pathfinding; driver CDP (`tools/agente/driver.mjs`) y **servidor MCP stdio** con 10 herramientas (`sesion_lanzar`, `sesion_unirse`, `mover`, `pulsar`, `estado`, `eventos`, `usar_casa`, `salir_casa`, `esperar`, `desconectar`); el agente adopta su casa persistida (modal «UTILIZAR CASA») y sobrevive relanzamientos con perfil+origen; el snapshot expone el `partidaId` real al unirse por id; verificación `AGENTE_OK` (movimiento, combate real, botín, casa, persistencia), `MCP_AGENTE_OK` (protocolo E2E), `AGENTE_MP_OK` (host Firebase real + `sesion_unirse` con movimiento sincronizado, smoke `smoke_agente_mp.mjs`) y demo exploradora con BFS
- **Costura continua entre nodos**: se cruza por toda la franja del borde donde ambos nodos tienen suelo (no solo una celda); los bordes sin nodo vecino quedan como muro/bosque. Corrige el desfase de filas (`df`) entre rejillas de distinto tamaño. Spec `costuraContinua`
- **Mundo contiguo (pico en el borde)**: al salir de la rejilla se resuelve la celda del nodo vecino en coordenadas de mundo; se puede picar la celda contigua del otro nodo para abrir paso. Sin nodo vecino, la "nada" bloquea
- **Zonas abiertas como campo**: tema `campo` (césped, caminos, flores, árboles) para nodos `abierto`, sin assets nuevos
- **Población determinista por nodo**: `generarPoblacion(seed, celdas, dificultad, spec)` — la población es función del mapa; `PoblacionSpec` extensible por nodo (`modo`, `densidad`, `tipos`, `seed`). Spec `poblacion`
- **Identidad por pestaña**: `playerId` en `sessionStorage` (cada cliente/jugador distinto); al reanudar se adopta el `playerId` guardado. Cada cliente conserva su propio nodo activo en MP (no salta al del host)
- **Reconexión robusta (propuesta g)**: detección de canal zombi (`oniceconnectionstatechange` + watcher de silencio ≥8s en guest/host), botón `REANUDAR CANAL` que intenta `restartIce()` (3 intentos) y cae a re-negociación vía Firestore, y gracia de 1.5s antes de elegir nuevo host para evitar carreras
- **Mundo completo al invitado**: el host transmite todos los nodos en formato compacto (gen + deltas + costuras), no solo el activo y 2 vecinos
- **Inmunidad de depuración `?inmune=1`**: el protagonista no recibe daño (solo pruebas)
- **Apertura de cofres**: texto flotante ascendente sobre el cofre con lo recogido (`+10 oro`, `+30 oro · +1 pócima`), además del log existente
- **Mapa en la mochila**: objeto permanente (`herramienta`, 0 kg, no consumible y no comerciable) con **VER MAPA**, que cierra la mochila y abre el mapamundi; se inyecta al reanudar sesiones antiguas; mochila en rejilla con scroll, tarjetas de objeto, modal más ancho y una columna en móvil; el mapa queda excluido del trueque; specs y smoke `smoke_mochila_mapa.mjs` (19 PASS)

### Changed
- **Bump `1.5.0 → 1.6.0`** (menor): casa por jugador A2–A4, mundo contiguo (costura continua, pico en el borde, tema `campo`), población determinista por nodo, identidad por pestaña, reconexión robusta y jugador agéntico v1 por MCP.

- **`posicion` en invitados**: el handler escribía `_ultimoPingGuest` también en el invitado (undefined) y abortaba la actualización de la posición remota; ahora el bloque `if (esHost)` engloba ambas líneas.
- **`smoke_headless`**: la densidad esperada usa `Math.round` (53) como la población determinista, no `floor` (52).
- **Estabilidad del host MP (G1)**: la elección/democión ignora fotos de caché de Firestore (`EstadoSala.desdeCache`), un `hostId` vacío ya no degrada al host y este repara el lease con `reclamarHost` (CAS); eventos `leer-estado-sin-host`, `estado-sin-host`, `host-reparado` y contador `vigilanciaCache`. Pendiente de confirmación en Firebase real
- **Entradas fantasma del host**: el cierre de un DataChannel viejo (reemplazado por un reintento de conexión) ya no borra la entrada nueva del mapa de remotos ni dispara elecciones fantasma
- **Conexiones atascadas**: `admitirCandidatos` ya no salta invitados con peer creado (re-oferta tras 8 s si el canal no abre) y el listener de answer/ICE del host HTTP se registra **antes** de enviar la oferta (antes podía perderse la respuesta si llegaba en el siguiente poll)
- **Reanudación del ex-host**: la sesión guarda `modo` (firebase/http); al reanudar se comprueba la sala en vez de autoproclamarse host con un id nuevo (split-brain de la 13 causas raíz)
- **CI de despliegue en rojo por un symlink local**: el repo trackeaba un `node_modules` que apuntaba a una ruta absoluta del equipo de desarrollo; en los runners `pnpm install` abortaba con `ENOTDIR` y los dos despliegues fallaban. Se elimina el enlace trackeado y `.gitignore` pasa a ignorar `node_modules` sin barra final (la barra solo ignora directorios) (`650f1fa`).

## Histórico (anteriores a 1.6.0, sin desglose por versión)

> Hasta la 1.6.0 el fichero acumulaba todas las entradas bajo `Unreleased` y sin cabeceras por versión. Este bloque conserva ese contenido íntegro (aprox. `v1.0.0`–`v1.5.0`) sin inventar un reparto que no consta en el historial.

### Added
- **F5 v1 — muerte, fantasma y resurrección**: al morir el jugador pasa a fantasma (atraviesa muros, sin atacar ni recoger loot), con cuerpo anclado, teletransporte al cuerpo y abandono; resurrección al 50 % con **pócima de resurrección** usada por un jugador adyacente; roster de todos los que pasaron y fin cuando todos están `fuera`; render y overlay de fantasma; specs `fantasma` y smoke `smoke_fantasma.mjs` (host muerto sigue siendo host, sin migración, resurrección y abandono con migración)
- **Diagnóstico MP `?diagmp=1`**: trazas `[DIAG-MP]` con resumen por segundo, lease, elección/migración y snap-back; sin el flag no imprime ni acumula. Documentado en `README.md`
- **Migración de host en multijugador** (propuesta `20261023a`, H1–H5): al caer el host (cierre de pestaña, abandono o pérdida de red) la partida elige **un único nuevo host** y los supervivientes siguen jugando con visión compartida — identidades estables (`playerId` persistente + `connId` por pestaña), presencia y lease en la sala (`hostEpoch` + `lastSeen`), **CAS de host** (transacción Firestore / endpoint `POST /partidas/:id/host` del signaling) con fencing por epoch, reconexión de los supervivientes al ganador con reenvío completo del mundo, metadatos de partida (inicio, dificultad, roster y progreso por jugador) que el nuevo host adopta para cerrar una tabla justa con los desconectados, y **ex-host que vuelve como invitado** (solo reclama host si no hay host vivo y gana el CAS); **corona de host** visible: badge en la barra superior, línea `HOST:` en el HUD, etiqueta `[HOST]` sobre el jugador y en la tabla final y en el lobby; fallback de cierre limpio con resultados parciales si no hay quórum; specs nuevas (`identidad`, `migracionHost`, `coordinadorSala` con fake Firestore, +11 del servidor) y smoke `smoke_migracion_host.mjs` (3 clientes: host + 2 invitados, cierre del host, un solo ganador, reconexión, NPCs, corona y ex-host invitado)
- **`window.SIGNALING_SERVER_URL`**: `getSignalingUrl()` respeta la URL fijada por la página (antes ignorada, siempre `:8080`) — útil para smokes y despliegues con signaling en otro puerto

### Changed
- **Bump `1.4.0 → 1.5.0`** (menor): migración de host en multijugador — elección única con CAS/epoch, reconexión de supervivientes, ex-host como invitado y corona `[HOST]`
- **Bump `1.3.0 → 1.4.0`** (menor): F4 completa — interés adaptativo, streaming de nodos hot/cold+LOD y MP compacto
- **F4a — interés adaptativo**: `radioSim`/`radioVis` dinámicos por dispositivo, clase, FPS y jugadores con histéresis (móvil 3/1, tablet 4/2, PC 5/3; explorador +1); el host mantiene autoridad 3 para acciones de remotos; los monstruos usan `radioVis`; helper puro `interes` con specs y smokes solo/MP
- **Mundo continuo F3 + coop WebRTC multi-invitado**: costuras/render multi-nodo y cruce caminando, invitado MP continuo, coop manual multi-invitado con QR en 3 partes y UI por rol; bump `1.2.0 → 1.3.0`
- **Escenario ampliado 60×60 → 80×80**: +78 % de superficie (3.600 → 6.400 celdas) y densidad de enemigos reescalada (40 → 70 base) para que la exploración pese; sin cambios de persistencia ni red (ronda 20261025a)
- **Bump `1.1.2 → 1.2.0`** (menor): escenario ampliado 80×80 desplegado
- **Controles uniformes**: se elimina el acordeón inferior y el selector AUTO/TÁCTIL/ACORDEÓN; el dock de acciones se usa en todos los dispositivos (móvil, tablet y PC), visible también en PC, en modo icono (sin texto) y con la misma disposición (`6423eea`, `9a19db1`)
- **Zoom por defecto 1 → 2** (celda 64px, mitad del slider) y toggle de debug de la tecla `D` a **`F9`** (`939aea2`, `821012a`)
- Housing: persistencia bajo clave fija `mazerpg.casa.local` (una sola casa por dispositivo) y limpieza de casas legacy por `idLocal`
- Renderer: dibuja por las dimensiones reales del nodo activo (soporta nodos menores que el mundo, p.ej. la casa contenida)
- Estandarización de configuración de sprites a formato basado en puntos (`e0c31e7`)
- Consolidación de configuración de sprites en un único JSON centralizado (`eaf31f4`)
- Externalización de configuración de sprites y mejora de manejo de errores (`8202c84`)
- Migración del motor del juego a sistema de sprites basado en metadatos con STRUCTOR (`81773c3`)
- Documentación del sistema de sprites con instrucciones de despliegue (`a411b4d`)
- Asignación de sprites a jugadores (`90dcd59`, `38480ef`, `96b3eec`)
- Ajustes varios de configuración de sprites (`03cadbb`, `d867863`, `b4e8044`)
- Migración de npm a pnpm y actualización de AGENTS.md (`6be78ee`)
- Arte del laberinto: autotile, muros con cuerpo y viñeta; sprites de 41 a 0 errores (`54e43e0`)
- Firebase unificado al proyecto `mazerpg-b2aa4` (`.firebaserc`, `projectId` y service account) (`0a354b4`)

- **Mapamundi del mundo persistente** (`M` / OPCIONES → MAPA): overlay con layout puro de la cadena (`src/world/mapamundi.ts` + specs), terreno downsampled LOD solo de nodos descubiertos, costuras, casa como icono y jugador; descubrimiento por jugador (host/solo cadena visitada; invitado solo activo+vecinos de F4b.3); bloquea el input sin pausar la simulación; `M` reservada en keybinds; smoke `smoke_mapamundi` y verificación MP en `smoke_costura_mp`
- **F4b.3 — MP compacto**: HTTP/manual recibe el nodo activo completo y los vecinos como `gen + deltas + costuras` (log de deltas del host con LWW); la casa personal va como `datos`; fallback al mapa completo F3 con Firebase o payload >64 KiB; specs `mundoRemoto` y smokes de coop/housing/cofres/balrog/salida/trueque
- **F4b.1 — streaming de nodos**: cadena de 5 zonas (`raiz` + `zona-abierto-1` 80×80 + `zona-abierto-2..4` 40×40), clasificación `activo/hot/lod/cold` por viewport (hot +8, cap 3; lod +40), LOD de miniatura 1/4 atenuada y evicción de caches de cold; specs `streaming.helpers` y smoke de cadena; host/solo (MP con metadatos/deltas en F4b.3)
- **Coop WebRTC UI**: panel por rol (host/invitado), QR de oferta/respuesta en 3 partes con navegación ANTERIOR/SIGUIENTE, token visible, botones COPIAR OFERTA/RESPUESTA y **OPCIONES → INVITAR (WebRTC)** para reabrir el panel en partida; textos largos colapsados en «VER TEXTO (avanzado)»; helper puro `qrPartes` (`dividirEnPartes`/`reensamblarPartes`) con specs; `manualSdp` acepta respuestas legacy `{type,sdp}` y da errores específicos en vez de «Código inválido».
- **Mundo continuo (F3)**: costuras espaciales entre nodos (`salida`/`entrada`/`escalera` en bordes) con colocación derivada y apertura de bordes, render multi-nodo con cámara de mundo, cruce caminando sin fundido en solo/host y mundo continuo en el invitado MP (activo + hasta 2 vecinos, cámara interpolada); portales y casa siguen siendo teletransporte; botón DEBUG `🧵 COSTURA` para probar el cruce; specs de geometría (`costura.helpers`) y smokes `smoke_costura.mjs` + `smoke_costura_mp.mjs`
- **Salida aleatoria y fin de partida MP** (F4): salida en celda aleatoria a ≥15 del spawn (`esSalida` + sección `|X`, portal verde), espera inmune y reentrable en multijugador, roster congelado al primer jugador que sale, fin cuando todos están fuera (salida/muerte/desconexión), puntuación `oro + XP·2 + bajas·10 + tiempo` y tabla de resultados; `posicion`/`progreso` sincronizan datos de remotos; smoke 1 y 2 clientes (`126f412`…`2e493df`)
- **Balrog y cofre de titanio** (F3): un Balrog por mazmorra con stats fijas (200 HP, 500 XP), escala visual 1,5× y fallback programático llamativo; cofre de titanio 0–1 (100 oro) y llave de titanio persistente que el boss suelta al morir, con autoridad del host también si mata un invitado; smoke 1 y 2 clientes (`b33dab7`…`a0cb1e3`)
- **Cofres, llaves y salas de tesoro** (F2): 1–5 cofres de hierro y 0–3 de acero en salas del BSP, llave reutilizable garantizada por tipo, apertura bump-to-open con mensaje de llave faltante, oro directo al inventario (10/30), persistencia por deltas LWW, secciones de mapa `|C`/`|K` para invitados, render de cofres/llaves y HUD de llaves; smoke 1 y 2 clientes (`9ee3995`…`542b3bf`)
- **Oro**: material apilable con peso (10 g/moneda), drops por tipo de enemigo al morir (Goblin 1–3 … Balrog 25–50), recogida al pisar y contador en HUD + dropdown de estadísticas — F1 de la serie oro/tesoros (`eea1e49`, `e91714f`, `44402a5`)
- **Smoke de multijugador Firebase** (`scripts/smoke_firebase.mjs`): 2 clientes reales con claves inyectadas — sala + conexión + posición sincronizada; `SMOKE_GUEST_URL` permite probar un invitado contra la web desplegada (cross-origin Pages↔local). Veredicto del fallo del mando en Pages: **sala fantasma** en la lista (no bug de código)
- **Badge de versión en el lobby**: «v1.1.0» discreto abajo a la derecha (`position: fixed`, se oculta con el lobby) + `console.log` de arranque; la versione la inyecta Vite desde `package.json` (`define: __VERSION__`) — bump `1.0.0 → 1.1.0` (comercio v1 + UI por dispositivo) para saber qué está desplegado tras cada subida
- **Comercio F2 — UI de trueque**: entrada por OPCIONES → COMERCIAR (selector de jugadores conectados), ventana de invitación (ACEPTAR/RECHAZAR) y ventana de trueque con cestas editables por clic (spinner ± para apilables, clamp por stock), oferta del otro visible en vivo (`trade_offer`/`trade_state`), doble confirmación con estados (`propio/otro-confirmado`), cierre automático por `trade_apply` y limpieza por desconexión; dominio puro `ui/truequeModelo.ts` con tests y ronda UI-real en el smoke (`361e260`, `3ebad61`, `be555cc`, `5835a60`, `6409250`)
- **Comercio F1 — trueque entre jugadores** (propuesta comercio): dominio puro `core/intercambio.ts` (cestas saneadas, disposición verificada, aplicación **atómica** con capacidad) + `core/gestorTrueques.ts` (máquina de estados por par: `propuesta → confirmada_uno → aplicada/cancelada`) + protocolo `trade_*` **host autoritativo** con export fresca al confirmar (`trade_apply` difunde el estado final de ambos) + limpieza al desconectar + smoke 2 clientes reales (`scripts/smoke_trueque.mjs`, TRUEQUE_OK) (`0ec911f`, `01b2564`, `329274c`, `db29001`)
- **Fix duplicados de bulto**: el panel EQUIPO oculta solo la copia equipada (bulto superset) y la ventana de trueque excluye lo equipado de su stock (`6409250`)
- **UI de acciones por dispositivo** (espec `spec-2-ui-dispositivo-v1`): acordeón/dock según pantalla — **dock táctil** translúcido en tablet con colapso a pastilla persistido, **teclas remapeables** en PC (panel ASIGNAR TECLAS con captura; defaults `1-6`/`e`, reservadas WASD/flechas/Enter/F9/Esc, badges de tecla, selector AUTO/TÁCTIL/ACORDEÓN persistente), **acordeón full-width desplegado** en móvil con banda inferior dinámica (`ALTO_UI_BOTTOM` medido) y dominio puro con tests (`keybinds`, `esquemaAcciones`) (`da6f2d5`, `b850a67`, `821012a`, `0f98bcf`, `1f4ee00`, `939aea2`)
- **Movimiento con WASD** además de las flechas (mismos deltas), con parada de caminata al soltar (`821012a`)
- **Smoke headless**: aserciones del esquema UI de acciones (clase `esquema-*` en body, `#actionDock` en el DOM)
- **Inventario y equipamiento**: catálogo de items (`ItemDef`: tipo equipo/consumible/material, ranura, manos, bonos, peso, dano, pieza visual) + dominio puro (7 ranuras, reglas de empuñadura, bonos, stats efectivos = base + equipo, mochila con peso) (`3bd12c8`, `f8a959a`, `7296804`)
- **Panel de equipo y mochila** estilo RPG clásico (muñeco + bulto) con **arrastrar y soltar** (equipar/desequipar, validación por ranura, clic como fallback), stats `base→total` y preview; **usable in-game** (botón 🎒 / tecla E) (`1c2692d`, `73a172e`, `ba173b7`)
- **Loot**: los mobs sueltan botín al suelo que se recoge al pisar (tabla ponderada `config/botin.ts`), **propiedad real** (bulto con kit inicial que se llena al lootear, equipo acumulable) (`f462393`, `4b7bcd7`)
- **Pico** empuñable (habilita cavar, −1 al daño) y **flechas como munición** del arco; **peso máximo según fuerza** con **penalizaciones de sobrecarga** (ataque/defensa/movimiento) (`14734ed`, `a6a8df7`, `5451cfd`)
- **Persistencia** del equipo y la mochila en la sesión guardada (contrato versionado `InventarioGuardado`, migración de IDs legados) (`6f716b4`, `54658f8`, `7512070`)
- Multijugador **SERVIDOR LOCAL**: conexión + **admisión automática** (check cada 10 s), mapa, movimiento y **efectos sincronizados** en host e invitados (`328d239`, `2f22fc7`, `099357f`, `1f5b406`, `b6eb3e0`, `23a6fc9`)
- Piezas de avatar por capas v1: casco, melena, peto y botas componibles sobre el sprite intacto (arte programático `scripts/gen_piezas.py` + registro `piezas.json`), ranuras on/off en el modal, kit unisex con migración de IDs guardados y casco v2 (`1a352cd`, `f8a959a`, `498ef26`, `7296804`)
- Género de punta a punta: sheets femeninos (`players_f`, `hero_custom_f`, `jugadoras`), selector HOMBRE/MUJER en la creación de personaje y base F ligera (dimorfismo resuelto en piezas) (`7d017f7`, `f049919`, `9682ecd`)
- Avatar con tintes por zonas (piel, pelo, torso, piernas): compositor canvas con remapeo de paletas por clase, editor en el modal de personaje con preview, persistencia en sesión/partida y apariencia viajando en el protocolo a remotos (`3d5469b`…`7bec1bd`)
- Mundo persistente (fase 2): persistencia completa fuera de la burbuja — las ediciones válidas (cavar, objetos, decor y escenario) viajan como delta también fuera del radioSim (`4e1a7b2`, `b498d27`, `3aeb7ce`)
- Snapshot por nodo (formato 1): foto de enemigos/escenario/celdas persistida y restauración fiel al travesar entre nodos, con guard anti-race de doble cruce (`e43cd8b`, `bdd98d5`, `6a30dfc`)
- Casa duradera: espejo local del contrato de mundos (deltas + snapshot) como persistencia de la casa cuando no hay Firebase (`5e8584b`)
- Serialización de mapa v2 (secciones dispersas + presupuesto): decor/escenario viajan al invitado — los huéspedes ven el arte de la casa (`8df8d6a`, `59990b7`)
- Reglas de seguridad de Firestore versionadas y despliegue de reglas en CI solo en merge (`212f0d2`, `7fa4f2a`)
- Smoke headless de 1 cliente sobre `dist/` (`scripts/smoke_headless.mjs`): arranque limpio con casa, travesía ida/vuelta por el conector real, recarga con casa duradera (espejo local); CDP con Chromium headless (binario Playwright del sistema)
- Arte de la casa: suelos de madera/baldosa/alfombra, muros de interior (yeso + zócalo) y mobiliario (cama, chimenea, mesa, silla, estante) — `verification/gen_house.py` → `public/sprites/house.png` (grupo `escenario_casa` en `sprites.json`)
- El portal de housing se dibuja como una casita que emite pulsos para llamar la atención
- Debug: botón "🏠 A MI CASA / AL MAPA" para teletransportarse al housing y volver (solo con modo desarrollo)
- Housing contenido (fase 1): generador `planta` v2 crea un plano de vivienda (retícula de habitaciones con puertas, perímetro cerrado, sin exteriores) y la casa usa dimensiones propias
- Aviso "HOUSING ENCONTRADO" en el lobby: permite reutilizar la casa guardada o crear una nueva
- Conectores de vuelta (espejo tipo `entrada`) en el conector de zona y el portal de casa: ida y vuelta reales entre nodos
- Sprite-based rendering engine y STRUCTOR tool v1 (`3a7f572`)
- Integración de metadatos de sprites externos y mejora de lógica de carga (`2bc5c9d`)
- Soporte para hojas de sprites servidor en STRUCTOR (`5a8bbd4`)
- Editor bidireccional de mapeo de sprites en STRUCTOR (`9c598cc`)
- Sincronización bidireccional en tiempo real de metadatos en STRUCTOR (`56437af`)
- Clonación de acciones en STRUCTOR (`d98cc27`)
- Adaptabilidad de UI de STRUCTOR a diferentes tamaños de pantalla (`4d88fbb`)
- Migración completa a sprites con STRUCTOR v1.3 (`d8d7675`)
- JSON drawer y simulación mejorada en STRUCTOR (`5443987`)
- Migración a sprite-based rendering con STRUCTOR v1.4 (`221a262`)
- Refinamiento de STRUCTOR con pestañas y lógica de fotograma anterior (`ec3c2cc`)
- Migración a sprite-based rendering con STRUCTOR v1.5 (`bca032f`)
- Soporte de sprites VFX y redimensionamiento dinámico del mapa (`021667d`)
- Modo multijugador HTTP con servidor de señalización externo (`bab0b3b`)
- Píldoras formativas LEARN sobre WebRTC, signaling híbrido, buffering ICE y host-authority con snapshots (`9f6bc75`, `8dc717a`)
- Píldora LEARN introductoria a WebRTC ampliada con conceptos pormenorizados (`b83f001`)
- Píldoras LEARN de Arquitectura del Juego: separación render/lógica, singleton state container y command queue (`5a757b3`)
- Píldoras LEARN de Entidades y Patrones: herencia + interfaz, state machine ligero y callback pattern (`3e3e350`, `87d5249`)
- Píldoras LEARN de Renderizado y Sprites: fallback visual, fog of war y sprite mapping tool (`d57fa48`)
- Píldoras LEARN de Generación de Mundos: BSP, serialización compacta y garantía de conectividad (`fb0e822`)
- Píldoras LEARN de Tooling y TypeScript: multi-entry build, strict mode e inyección de configuración (`fb0e822`)
- Wizard de lobby modo-primero: flujo modo → personaje → crear/unirse, con multijugador Firebase, cooperativo WebRTC manual, solo local y servidor local (`20d0b3a`)
- Servidor local de signaling (Node sin dependencias, `server/signaling.mjs`) para el modo Servidor Local del lobby; arranque `node server/signaling.mjs` o `pnpm signaling` (`6afdb45`)
- Mundo persistente (fase 1): modelo de mundo jerárquico con `NodoMundo`/`ConectorMundo`/`DeltaMundo`, formato de delta `fmt=1` y resolución last-writer-wins (`e125ae8`)
- Generadores de mundo versionados y deterministas por seed: mazmorra, abierto, planta y natural (`d1f713f`, `35e7c3f`)
- `GestorMundo`: árbol de nodos, nodo activo y conectores entre mapas (`4b79f8c`)
- Burbuja de realidad de doble radio: `radioSim` (simulación y sincronía) vs `radioVis` (render) (`704a1fd`)
- Persistencia retrocompatible del mundo en Firestore: subcolección `partidas/{id}/mundos/{nodoId}` con deltas versionados (`beae01c`)
- Housing local: nodo personal con dueño y portal estricto (visitable solo con el dueño online) (`18227f5`, `2d295e8`)
- Arranque del mundo vía `GestorMundo` con getter de compatibilidad `game.mapaLaberinto` (`ff30371`)
- Runner de tests `pnpm test` para los specs de mundo, generadores y persistencia (`e784b67`)
- Demo desplegada en GitHub Pages (base relativa + workflow) (`2fb27b4`, `2eca656`)

### Fixed (anteriores)
- **LA GUARDIA y colisión entre aliados**: el invitado invocado perdía vida al empujar al host (la colisión transfería 1 HP) y podía quedar tras un muro o desincronizado porque el invitado no-host también ejecutaba el teleport en local. Ahora la colisión solo bloquea, la guardia la resuelve únicamente el host (el invitado solo la solicita), los destinos se eligen por BFS sin atravesar muros ni ocupar celdas, se descartan movimientos pendientes y el host sincroniza su posición; regresión en `smoke_costura_mp` (sin daño al empujar, celda transitable, host/guest sincronizados).
- **Coop WebRTC manual: el invitado no entraba en la partida**: el host mantenía al invitado bajo la clave provisional `GUEST_*` y creaba una segunda entrada con el id real y `dc:null`; `handshake_ack` llamaba a `enviarMapaAlInvitado` sobre esa entrada y no enviaba mapa/objetos. Ahora el handshake migra `GUEST_*` al id real, un alias provisional→real enruta los mensajes del DataChannel, oferta/respuesta llevan token visible (multi-invitado), se puede copiar con un botón y **OPCIONES → INVITAR (WebRTC)** reabre el panel en plena partida; smoke `scripts/smoke_coop_webrtc.mjs` (2 invitados, host con 2 remotos reales y ambos dentro). TURN/reconexión queda en `20261010g`.
- **El invitado no veía el tiling de la casa en multijugador**: al cruzar el host a su vivienda, el invitado recibía el arte de la casa pero seguía renderizando suelo/muros de mazmorra, y en HTTP ni siquiera recibía el mapa nuevo. Causa doble: (1) el invitado no tiene nodo propio en su `GestorMundo`, así que `Renderer.setAmbiente()` se quedaba en `dungeon`; ahora el host envía `ambiente` en el mensaje `mapa` y el invitado lo aplica; (2) `reenviarEstadoAInvitados()` comprobaba el transporte Firebase y `conmutarSnapshotEnemigos()` exigía `persistenciaMundo`, de modo que en HTTP el cruce de nodo no reenviaba nada; ahora ambos usan el transporte MP activo y el reenvío sin persistencia va tras el cruce. Regresión cubierta en `scripts/smoke_housing_mp.mjs` (host entra/sale de casa → invitado 9×16 con `casa_suelo_*`, vuelta a 60×60 `dungeon`) (`f6b5dd3`)
- **Bump `1.1.1 → 1.1.2`** (parche): el badge de versión del lobby (`v1.1.2`) distingue el build con el fix de housing en MP de los anteriores
- **El lobby en móvil mostraba los controles de partida**: el dock de acciones (🔥 BOLA FUEGO, 🎒 EQUIPO) se encendía en el menú inicial y tapaba los botones de modo (COOPERATIVO, REANUDAR PARTIDA). Causa: el listener de `resize` aplicaba el esquema de UI de partida, y en móvil `resize` se dispara al moverse la barra de direcciones; además, al volver al lobby desde una partida el dock no se ocultaba. Ahora `resize` solo recalcula dimensiones y `hideCanvas()` oculta también el dock. Regresión cubierta en `scripts/smoke_ui_movil.mjs` (Chrome headless, viewport de smartphone) (`4fb6c2b`)
- **Lobby en móvil: nada queda bajo la barra de direcciones**: `body` y `#lobby` se dimensionan con `dvh` (alto visible real) en vez de `vh` (alto con la barra dentro), con `env(safe-area-inset-bottom)` para el gesto inferior y el notch (`4fb6c2b`)
- **Bump `1.1.0 → 1.1.1`** (parche): el badge de versión del lobby (`v1.1.1`) distingue el build con el fix de UI móvil de los anteriores, para que la comprobación en el móvil sea inequívoca (`9819c44`)
- **Habilidades del invitado en multijugador**: la bola de fuego, el arco, el radar, el torbellino, congelar y parar caminata se descartaban si el invitado estaba fuera de la burbuja del host; ahora el cliente que dispara valida con su propia visión y el host aplica. El arco viaja con `targetId` (el objetivo lo elige la niebla del invitado y el host lo resuelve por id) y `arrow_spawn` usa la posición real del emisor; regresión cubierta en `smoke_cofres.mjs` (flecha del invitado daña al objetivo) (`310c217`)
- **Invitado en multijugador**: solo predecía el movimiento y no ejecutaba la lógica local; ahora resuelve su acción en local (recoge oro, abre cofres, recoge llaves y usa portales) además de enviarla al host. La posición tras portal se sincroniza también en HTTP (antes solo Firebase). Regresión cubierta en `smoke_cofres.mjs` (oro y portal del invitado) (`ea44d33`)
- Modo un jugador: el personaje no se movía (teclado ni tap) — regresión de `b6eb3e0`: `intentarMover` encolaba la acción `mover` con id literal `'local'` sin transporte multijugador activo, pero `resolverAccion` resuelve la entidad por `idLocalActivo` (`network.idLocal`) y la descartaba con «No se encontró entidad»; el id encolado ahora refleja `idLocalActivo` (nuevo smoke de regresión `scripts/smoke_movimiento.mjs`, verificado red→green y validado en Pages) (`dfebd69`)
- Reanudar partida: una sesión legada rol `host` con `roomId` vacío lanzaba `FirebaseError: CollectionReference.doc() cannot be called with an empty path` al crear la persistencia del mundo — ahora valida el `roomId` y cae limpiamente a modo solo (`9240d9b`)
- Modo solo: `onSelectMode('solo')` fija `modoMultijugador='manual'` para que el lado local sea autoritativo incondicionalmente (defensivo) (`a104a94`)
- Multijugador SERVIDOR LOCAL: el invitado no conectaba, se quedaba en el spinner, no recibía el mapa y no sincronizaba movimiento ni efectos — el código estaba cableado al transporte Firebase en vez del activo HTTP (`9711054`, `c3f862b`, `1f5b406`, `b6eb3e0`, `23a6fc9`)
- Errores de Firestore se muestran en el front (banner + log) y el flujo hace fail-fast (no se crea sala si Firebase falla) (`773f159`, `1728f5c`)
- Modal de personaje compacto: caja de 1076px a 667px — GUARDAR visible sin scroll desde 667px de alto; tema mazmorra aplicado a los modales (vars `--oro*` movidas a `:root`) (`75f45f1`)
- Host-authoritative en portales: una entidad remota (invitada) o un NPC que pisa el portal del host ya no conmuta el nodo activo global — el anfitrión cruza y el reenvío lleva a los invitados al nuevo nodo; además, un NPC con coordenadas fuera de la rejilla activa se abstiene y lo delata con `[DIAG]` en vez de tumbar el game loop
- Crash del game loop del invitado al cruzar el host de nodo: el estado completo (mapa v2 + enemigos + objetos) se reenvía tras cada cruce con el nodo ya rehidratado, la foto de enemigos se acota a las dims del destino (`restaurarEnemigos`) y el invitado descarta NPCs con coordenadas fuera de su rejilla
- Arbitraje LWW real: el tick del autor viaja por red y se respeta entre clientes (`67fe781`)
- El plegado LWW por celda ya no pierde efectos ortogonales: la clave de plegado pasa a (celda, tipo, campo) — cavar + objeto/decor/escenario de la misma celda coexisten en el snapshot plegado (la recarga deja la celda transitable y con su objeto)
- Firebase: la historia persistida del nodo destino (casa incluida) se rehidrata al travesar el conector en el lado con persistenciaMundo, antes de enviar el mapa al invitado
- El portal de casa ya no se coloca en la esquina META/salida del mapa: se ubica en una celda céntrica transitable (y el retorno desde la casa aterriza en el centro, no en la salida)
- `teleportarPortalClasico` ya no crashea si la entidad queda fuera del nodo activo (guardas de límites)
- El arranque ya no se tumba si `localStorage` está lleno (`QuotaExceededError`): `guardarCasa` degrada con aviso y la casa sigue viva en memoria
- `sprites.json`: eliminada la entrada `food_apple -> sprites/apple.png` (fichero inexistente) que provocaba el falso aviso "Modo geométrico activo (Sprites faltantes)"
- Enemigos por-nodo: al atravesar un conector se descartan los del nodo anterior (evita accesos fuera de la rejilla del nodo activo)
- Fallos de interacción de invitados y optimización de suavizado de cámara (`7c17fa9`)
- Desincronización multijugador y problemas de sprite fallback en NPCs (`438e7c4`)
- Corrección de estado de respawn (`7c874ca`)
- Escudos-burbuja recogibles: consumen la burbuja, otorgan 30 s de inmunidad, se sincronizan y avisan en el log (`22d1d8a`)
- Lobby: los dados se tiran sobre el protagonista vivo (rescate del refactor de lobby) (`57bfc9b`)
- El invitado HTTP ya no siembra un mundo local (guard de autoridad por modo) (`896cf28`)
