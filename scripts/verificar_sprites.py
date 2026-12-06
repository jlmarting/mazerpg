#!/usr/bin/env python3
"""Verifica que cada rect de `src/config/sprites.json` tenga píxeles de verdad.

Motivo: un rect puede existir, ser válido como número y estar sobre una zona
vacía de la lámina. El SpriteManager lo registra igual (la imagen es
transparente), así que el estado se dibuja como nada y el fallback del renderer
no se activa. Pasó con los seis `defending` de jugadores: al recibir daño el
personaje desaparecía 500 ms.

Este script es el control que el spec de TypeScript no puede hacer (no hay
decodificador de PNG en el bundle de specs): abre la lámina y mira los píxeles.

Uso:
    python3 scripts/verificar_sprites.py             # repo actual
    python3 scripts/verificar_sprites.py --config x.json
    python3 scripts/verificar_sprites.py --verbose

Salida: 0 si todos los rects tienen contenido; 1 si alguno está vacío, fuera de
límites o apunta a una lámina que no existe. Los rects repetidos dentro de una
misma clase se avisan (firma de placeholder copiado) pero no fallan, porque en
NPC la duplicación es intencionada.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
PUBLICO = RAIZ / "public"
CONFIG_POR_DEFECTO = RAIZ / "src" / "config" / "sprites.json"


def cargar_laminas(recursos: dict[str, str]) -> dict[str, Image.Image]:
    laminas: dict[str, Image.Image] = {}
    for nombre, ruta in recursos.items():
        fichero = PUBLICO / ruta
        if not fichero.exists():
            continue
        laminas[nombre] = Image.open(fichero).convert("RGBA")
    return laminas


def main() -> int:
    parser = argparse.ArgumentParser(description="Comprueba que los rects de sprites.json tengan píxeles.")
    parser.add_argument("--config", type=Path, default=CONFIG_POR_DEFECTO)
    parser.add_argument("--verbose", action="store_true", help="lista también los rects correctos")
    args = parser.parse_args()

    doc = json.loads(args.config.read_text(encoding="utf-8"))
    recursos = doc.get("recursos", {})
    mapeo = doc.get("mapeo", {})
    laminas = cargar_laminas(recursos)

    vacios: list[str] = []
    fuera: list[str] = []
    sin_lamina: list[str] = []
    repetidos: list[str] = []
    total_rects = 0
    total_estados = 0

    for categoria, clases in mapeo.items():
        for clase, estados in clases.items():
            firmas: dict[tuple[int, int, int, int], str] = {}
            for estado, info in estados.items():
                total_estados += 1
                nombre_lamina = info.get("imagen")
                lamina = laminas.get(nombre_lamina)
                if lamina is None:
                    if nombre_lamina not in recursos:
                        sin_lamina.append(f"{categoria}/{clase}/{estado}: imagen '{nombre_lamina}' no está en recursos")
                    else:
                        sin_lamina.append(
                            f"{categoria}/{clase}/{estado}: no se pudo abrir public/{recursos[nombre_lamina]}"
                        )
                    continue
                ancho, alto = lamina.size
                for i, p in enumerate(info.get("puntos", [])):
                    total_rects += 1
                    etiqueta = f"{categoria}/{clase}/{estado}[{i}] ({p['x']},{p['y']},{p['w']}x{p['h']})"
                    x, y, w, h = p["x"], p["y"], p["w"], p["h"]
                    if w <= 0 or h <= 0:
                        fuera.append(f"{etiqueta}: tamaño no positivo")
                        continue
                    if x < 0 or y < 0 or x + w > ancho or y + h > alto:
                        fuera.append(f"{etiqueta}: se sale de la lámina {ancho}x{alto}")
                        continue
                    if lamina.crop((x, y, x + w, y + h)).getbbox() is None:
                        vacios.append(f"{etiqueta}: rect vacío (sin un solo píxel opaco)")
                        continue
                    firma = (x, y, w, h)
                    if firma in firmas:
                        repetidos.append(f"{categoria}/{clase}/{estado}[{i}] repite el rect de {firmas[firma]}")
                    else:
                        firmas[firma] = f"{estado}[{i}]"
                    if args.verbose:
                        print(f"ok   {etiqueta}")

    print(
        f"\n{len(mapeo)} categorías · {total_estados} estados · {total_rects} rects · "
        f"{len(laminas)} láminas leídas"
    )
    for aviso in repetidos:
        print(f"aviso  {aviso}")
    for error in sin_lamina + fuera + vacios:
        print(f"ERROR  {error}")

    problemas = len(sin_lamina) + len(fuera) + len(vacios)
    if problemas:
        print(f"\n{problemas} problema(s): {len(vacios)} vacíos, {len(fuera)} fuera de límites, {len(sin_lamina)} láminas")
        return 1
    print("\nTodos los rects tienen contenido.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
