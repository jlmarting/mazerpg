# Runtime vendorizado

`personajes-runtime.js` y `personajes-runtime.d.ts` son una **copia generada**
del núcleo del taller:

```
~/mazerpg-lab/runtime/dist/
```

No se editan a mano. Para actualizarlos:

```bash
# en el taller
npx tsc -p runtime/tsconfig.json

# en el juego
node scripts/sync-runtime.mjs --from ~/mazerpg-lab/runtime/dist
node scripts/sync-runtime.mjs --check
```

`SHA256SUMS` permite detectar deriva. El adaptador del juego
(`src/render/personajes3d.ts`) reexporta `Rig`, `Z`, `pivoteDe`,
`grupoDeNodo`, `tintar`, `fusionarModelo` y los tipos del runtime.
