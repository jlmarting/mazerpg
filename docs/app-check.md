# App Check y hardening de Firebase

Documento de operación de la ronda `20261129c-app-check-hardening` (propuesta
`20261129b`). Cubre el cliente, las reglas de Firestore, la activación en consola y
el rollback.

## 1. Modelo de seguridad

- La app **no usa autenticación**: todo cliente escribe sin `request.auth`.
- **App Check** filtra clientes que no son la app legítima (reCAPTCHA en web).
- Las **reglas de Firestore** validan forma y rutas, pero no identifican usuarios.
- `firestore.rules` sirve solo `/partidas/**`; cada colección conocida valida sus
  claves de primer nivel y cualquier subcolección no declarada queda denegada.
- Orden de activación: **monitor → enforce**. En monitor se observan métricas sin
  bloquear; en enforce se rechazan las peticiones sin token válido.

## 2. Consola (lo hace el mando)

1. Firebase Console → **App Check** → Apps → registrar la app web del proyecto
   `mazerpg-b2aa4`.
2. Crear el proveedor **reCAPTCHA v3** y copiar la **site key**.
3. GitHub → Settings → Secrets and variables → Actions → nuevo secret
   `FIREBASE_APPCHECK_SITE_KEY` con esa site key.
4. **Debug token** (solo local/smokes): App Check → Apps → menú → *Manage debug
   tokens* → añadir un token fijo. Guardarlo **fuera del repo**, en
   `../config.txt` junto a las claves:
   ```text
   appCheckSiteKey: "6L..."
   appCheckDebugToken: "token-fijo-de-local"
   ```
5. Firestore → App Check → **monitor**. Verificar métricas durante unos días.
6. Pasar a **enforce** cuando las métricas muestren tráfico verificado y ningún
   cliente legítimo desconocido. Anotar la fecha y quién lo hizo.

## 3. Cliente

- `index.html` declara `appCheckSiteKey: "__FIREBASE_APPCHECK_SITE_KEY__"` y un
  hueco `__FIREBASE_APPCHECK_DEBUG__`.
- En local, `vite.config.ts` sustituye ambos desde `../config.txt` (dev y build).
- En CI, los workflows de Hosting (merge/PR) y Pages sustituyen la site key con
  el secret. Sin secret, el marcador queda vacío y **App Check no se activa**.
- `FirebaseManager.activarAppCheck()` se ejecuta antes de crear Firestore; un
  fallo se reporta y nunca impide arrancar. Sin site key válida es **no-op**.
- El debug token se inyecta solo si existe en `config.txt`; nunca viaja en CI ni
  en producción.

## 4. Reglas de Firestore

Contrato actual (`firestore.rules`):

| Ruta | Claves permitidas | Notas |
|---|---|---|
| `partidas/{pid}` | `hostId, hostNick, hostEpoch, playerId, creacion, numJugadores, estado, lastSeen, jugadores, meta` | create exige las 9 base; update solo allowlist (compatibilidad con documentos antiguos) |
| `partidas/{pid}/jugadores/{jid}` | `nick, clase, apariencia, genero, inventario, actualizado` | exige `nick` y `clase` |
| `partidas/{pid}/conexiones/{cid}` | `id, nick, offer, answer` | borrado permitido |
| `.../conexiones/{cid}/iceCandidatesHost` o `iceCandidatesGuest/{iid}` | `candidate, sdpMid, sdpMLineIndex, usernameFragment` | create/delete; update denegado |
| `partidas/{pid}/mundos/{nodoId}` | `gen, ownerId, createdAt, updatedAt, ultimaCompactacionTick, snapshot` | create exige `gen`, `ownerId`, `createdAt`, `updatedAt` |
| `partidas/{pid}/mundos/{nodoId}/deltas/{did}` | `fmt, nodoId, fila, columna, autoria, tick, cambio` | `fmt == 1` y `nodoId` debe casar con la ruta |

Verificación local:

```bash
npm run test:rules
```

Levanta el emulador de Firestore (`:8089`) y ejecuta 19 casos allow/deny contra
`scripts/rules_test.mjs`. Es el **gate pre-merge** de cualquier cambio de reglas.

## 5. Despliegue y verificación

- Las reglas se despliegan **solo en el merge de `main`**
  (`.github/workflows/firebase-hosting-merge.yml`).
- Tras el deploy, ejecutar los smokes que escriben en Firestore:

```bash
node scripts/smoke_firebase.mjs
node scripts/smoke_migracion_host.mjs
node scripts/smoke_housing_mp.mjs   # requiere :8080 libre
node scripts/smoke_parcela.mjs
```

- Criterio: todos en verde y App Check en monitor sin errores nuevos.

## 6. Rollback

Si los smokes fallan tras el deploy de reglas:

1. Revertir el commit de reglas en `main` (`git revert <sha>` y push) para que CI
   redespliegue las anteriores; o
2. Desplegar manualmente la versión previa:
   ```bash
   git show <sha-anterior>:firestore.rules > firestore.rules
   firebase deploy --only firestore:rules --project mazerpg-b2aa4
   ```
3. Si el problema es App Check: volver a **monitor** en la consola; el cliente no
   cambia y sigue funcionando.

## 7. Límites

- App Check no sustituye autenticación ni permisos por usuario.
- Los debug tokens son una lista corta y manual: rotarlos y retirarlos al pasar a
  enforce.
- Pestañas abiertas con una versión antigua del cliente pueden fallar tras el
  endurecimiento; basta recargar.
- Las reglas validan la forma de primer nivel; el tamaño de `snapshot` queda al
  límite de 1 MiB por documento.
