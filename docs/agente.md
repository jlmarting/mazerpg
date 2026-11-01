# Jugador agéntico (MCP)

El juego puede ser habitado por un **agente externo** (p. ej. Hermes) con el mismo estatuto que un jugador humano: mismo cliente real, mismas reglas, mismas consecuencias. El agente entra por un **servidor MCP** que expone entrada de teclado y un snapshot de estado de solo lectura.

## Arquitectura

```
Agente (Hermes, script, LLM…)
        │  MCP (stdio, JSON-RPC)
        ▼
tools/agente/mcp-server.mjs
        │  CDP
        ▼
chrome-headless-shell ──► cliente real del juego (vite preview de dist/)
                              · teclado: KeyboardEvent en window
                              · estado: window.__mazerpgAgente (?agent=1)
```

- **Sin modo-diós ni protocolo paralelo**: el agente *es* un cliente real. Si una acción no se puede hacer con teclado, no se puede hacer.
- **Instrumentación opt-in**: el hook `window.__mazerpgAgente` solo se expone con `?agent=1`. Sin el flag no cambia nada (`window.game` ya existía).
- **Sin dependencias nuevas**: el transporte MCP (JSON-RPC por líneas) y el cliente CDP (`faye-websocket`, transitiva de firebase) usan lo ya instalado.

## Arranque rápido

```bash
pnpm build                          # dist/ con la instrumentación
node tools/agente/mcp-server.mjs    # servidor MCP en stdio (logs a stderr)
node tools/agente/demo-explorador.mjs --pasos 40   # demo autónoma
```

Configuración en OpenCode (ejemplo):

```json
{
  "mcp": {
    "mazerpg": {
      "type": "local",
      "command": ["node", "/ruta/al/repo/tools/agente/mcp-server.mjs"]
    }
  }
}
```

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `sesion_lanzar` | Lanza el cliente real en solo (dificultad y carácter configurables). |
| `sesion_unirse` | Se une a una partida por id (Firebase). Requiere host vivo; verificado en `scripts/smoke_agente_mp.mjs`. |
| `mover` | Movimiento por teclado (`arriba/abajo/izquierda/derecha`, wasd, flechas). |
| `pulsar` | Tecla cruda (habilidades `1-6`, `e` equipo…). |
| `estado` | Snapshot completo o sección (`sesion`, `personaje`, `entorno`, `inventario`, `habilidades`, `eventos`, `mapa`). |
| `eventos` | Combate/botín desde un `seq` (ring buffer de 100). |
| `usar_casa` | Entra en la casa del agente por el portal real. |
| `salir_casa` | Sale de la casa del agente por el portal de vuelta. |
| `esperar` | Deja avanzar la simulación (máx. 30 s). |
| `desconectar` | Cierre limpio (vuelca `localStorage`). |

### Snapshot v1

`estado` devuelve `sesion`, `personaje`, `entorno` (celda actual, enemigos vivos con distancia, botín en el suelo, casa), `inventario` (mochila, bulto, equipo, peso/capacidad/penalización), `habilidades` (acción + tecla) y `eventos`.

`estado({seccion:"mapa"})` devuelve la rejilla completa en **bitmasks** (1=sup, 2=inf, 4=izq, 8=der, 16=transitable), pensada para pathfinding (BFS) del agente.

## Persistencia (habitar el mundo)

- El agente reutiliza el **perfil de navegador** y el **mismo origen** (puerto de preview) para conservar `localStorage`.
- Si hay casa guardada, el lanzamiento pulsa «UTILIZAR CASA» como un humano: el agente **adopta su casa** en vez de crear otra.
- El cierre usa `Browser.close` para que Chrome vuelque el almacenamiento a disco.

## Verificación

```bash
pnpm test                        # specs de src/agent/* (rojo→verde)
node scripts/smoke_agente.mjs    # mover, combate real, botín, casa, persistencia
node scripts/smoke_mcp_agente.mjs# protocolo MCP E2E (10 herramientas)
node scripts/smoke_agente_mp.mjs # host Firebase real + sesion_unirse (movimiento sincronizado)
```

## Límites conocidos

- **Housing del invitado**: el invitado ya no es arrastrado a la casa del host (A1, `f24c177`); los espacios propios, permisos de visita y asíncrono N siguen pendientes ([[20261028b-housing-por-jugador]]).
- **Reconexión robusta**: implementada en `f24c177` ([[20261028a-reconexion-robusta]]); el agente la hereda como cualquier humano.
- **LLM fuera del bucle**: el MCP da las capacidades; el razonamiento lo pone el agente que lo consuma.
- **Autorización**: por ahora es la del lobby (el host invita/admite como a cualquier jugador); no hay TTL ni cuota específica de agentes.
