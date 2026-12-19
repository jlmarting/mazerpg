/**
 * Panel de personalización del avatar (antes de entrar al laberinto).
 *
 * Es DOM puro: el preview 3D vive en la escena de `main.ts`, detrás de este
 * panel. El editor solo mantiene el estado de las opciones y avisa al bucle.
 */
import { PALETAS } from '../../config/apariencia';
import {
  CLASES_JUGABLES,
  RANURAS_EDITOR,
  avatarPorDefecto,
  equipoPorClase,
  itemsPorRanura,
  nombreDeRanura,
  type OpcionesAvatar,
} from './avatar';

export interface EditorAvatar {
  actualizar(opciones: OpcionesAvatar): void;
  setEstadoCarga(texto: string | null): void;
  disponer(): void;
}

const ESTILOS = `
.av-editor {
  pointer-events: auto;
  display: flex; flex-direction: column;
  width: min(380px, calc(100vw - 32px));
  max-height: calc(100vh - 40px);
  overflow: hidden;
  padding: 20px 20px 16px;
  border: 1px solid rgba(217, 178, 95, 0.28);
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(18, 21, 27, 0.96), rgba(10, 12, 16, 0.97));
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.6);
  color: #e8e0cf;
  font-family: "Segoe UI", system-ui, sans-serif;
}
.av-editor h2 { margin: 0 0 4px; font-size: 22px; letter-spacing: 1px; }
.av-editor .av-cuerpo { min-height: 0; overflow-y: auto; padding-right: 6px; scrollbar-width: thin; }
.av-editor .av-cuerpo::-webkit-scrollbar { width: 7px; }
.av-editor .av-cuerpo::-webkit-scrollbar-thumb { background: rgba(217, 178, 95, 0.28); border-radius: 4px; }
.av-editor .av-hint { margin: 0 0 14px; font-size: 12px; line-height: 1.5; color: #9a917f; }
.av-editor .av-seccion { margin: 14px 0 0; padding-top: 12px; border-top: 1px solid rgba(217, 178, 95, 0.14); }
.av-editor .av-seccion > h3 { margin: 0 0 8px; font-size: 10px; letter-spacing: 2.5px; text-transform: uppercase; color: #d9b25f; }
.av-editor label.av-campo { display: grid; grid-template-columns: 92px 1fr; align-items: center; gap: 8px; margin: 5px 0; font-size: 12px; color: #c9c0ae; }
.av-editor select {
  width: 100%; padding: 6px 8px; border-radius: 6px;
  border: 1px solid rgba(217, 178, 95, 0.25);
  background: #14171d; color: #e8e0cf; font-size: 12px;
}
.av-editor select:focus { outline: 1px solid rgba(217, 178, 95, 0.6); }
.av-editor .av-tintes { display: grid; gap: 7px; }
.av-editor .av-tinte { display: grid; grid-template-columns: 92px 1fr; align-items: center; gap: 8px; font-size: 12px; color: #c9c0ae; }
.av-editor .av-muestras { display: flex; flex-wrap: wrap; gap: 5px; }
.av-editor .av-muestra {
  width: 24px; height: 24px; border-radius: 50%; cursor: pointer;
  border: 2px solid transparent; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.5);
}
.av-editor .av-muestra.activa { border-color: #f4e3b0; }
.av-editor .av-acciones {
  flex: 0 0 auto;
  display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px;
  padding-top: 12px; border-top: 1px solid rgba(217, 178, 95, 0.14);
}
.av-editor button.av-boton {
  flex: 1 1 auto; min-width: 96px; padding: 10px 12px; cursor: pointer;
  border-radius: 8px; border: 1px solid rgba(217, 178, 95, 0.3);
  background: rgba(217, 178, 95, 0.08); color: #e8e0cf;
  font-size: 11px; letter-spacing: 1.2px; text-transform: uppercase;
}
.av-editor button.av-boton:hover { background: rgba(217, 178, 95, 0.18); }
.av-editor button.av-boton.principal {
  background: linear-gradient(180deg, rgba(217, 178, 95, 0.9), rgba(180, 140, 60, 0.95));
  color: #17130a; font-weight: 700; border-color: transparent;
}
.av-editor .av-carga { margin-top: 10px; font-size: 11px; color: #d9b25f; min-height: 14px; }
`;

function inyectarEstilos(): void {
  if (document.getElementById('av-editor-estilos')) return;
  const estilo = document.createElement('style');
  estilo.id = 'av-editor-estilos';
  estilo.textContent = ESTILOS;
  document.head.appendChild(estilo);
}

function bonito(id: string): string {
  return id.replace(/_/g, ' ');
}

export function montarEditor(
  contenedor: HTMLElement,
  inicial: OpcionesAvatar,
  alCambiar: (opciones: OpcionesAvatar) => void,
  alEntrar: () => void,
): EditorAvatar {
  inyectarEstilos();
  contenedor.replaceChildren();

  const tarjeta = document.createElement('div');
  tarjeta.className = 'av-editor';
  contenedor.appendChild(tarjeta);

  let opciones: OpcionesAvatar = {
    clase: inicial.clase,
    equipo: { ...inicial.equipo },
    zonas: { ...inicial.zonas },
  };

  const avisar = (): void => alCambiar({ clase: opciones.clase, equipo: { ...opciones.equipo }, zonas: { ...opciones.zonas } });

  const titulo = document.createElement('h2');
  titulo.textContent = 'Tu avatar';
  const pista = document.createElement('p');
  pista.className = 'av-hint';
  pista.textContent = 'Elige cuerpo, equipo y colores. Arrastra en la escena para girarlo.';
  tarjeta.append(titulo, pista);

  // --- Clase
  const seccionClase = document.createElement('div');
  seccionClase.className = 'av-seccion';
  const hClase = document.createElement('h3');
  hClase.textContent = 'Cuerpo';
  const labelClase = document.createElement('label');
  labelClase.className = 'av-campo';
  const spanClase = document.createElement('span');
  spanClase.textContent = 'Clase';
  const selectClase = document.createElement('select');
  for (const clase of CLASES_JUGABLES) {
    const opt = document.createElement('option');
    opt.value = clase;
    opt.textContent = clase.replace(/_/g, ' ');
    selectClase.appendChild(opt);
  }
  selectClase.value = opciones.clase;
  selectClase.addEventListener('change', () => {
    opciones = { ...opciones, clase: selectClase.value, equipo: equipoPorClase(selectClase.value) };
    render();
    avisar();
  });
  labelClase.append(spanClase, selectClase);
  seccionClase.append(hClase, labelClase);

  // --- Equipo
  const seccionEquipo = document.createElement('div');
  seccionEquipo.className = 'av-seccion';
  const hEquipo = document.createElement('h3');
  hEquipo.textContent = 'Equipo';
  seccionEquipo.appendChild(hEquipo);

  for (const ranura of RANURAS_EDITOR) {
    const ids = itemsPorRanura(ranura);
    const label = document.createElement('label');
    label.className = 'av-campo';
    const nombre = document.createElement('span');
    nombre.textContent = nombreDeRanura(ranura);
    const select = document.createElement('select');
    const vacio = document.createElement('option');
    vacio.value = '';
    vacio.textContent = '— sin pieza —';
    select.appendChild(vacio);
    for (const id of ids) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = bonito(id);
      select.appendChild(opt);
    }
    select.value = opciones.equipo[ranura] ?? '';
    select.addEventListener('change', () => {
      opciones = {
        ...opciones,
        equipo: { ...opciones.equipo, [ranura]: select.value === '' ? null : select.value },
      };
      avisar();
    });
    label.append(nombre, select);
    seccionEquipo.appendChild(label);
  }

  // --- Tintes
  const seccionTintes = document.createElement('div');
  seccionTintes.className = 'av-seccion';
  const hTintes = document.createElement('h3');
  hTintes.textContent = 'Colores';
  seccionTintes.appendChild(hTintes);
  const tinteNodos = new Map<string, HTMLElement>();

  for (const zona of ['piel', 'pelo', 'torso', 'piernas'] as const) {
    const fila = document.createElement('div');
    fila.className = 'av-tinte';
    const nombre = document.createElement('span');
    nombre.textContent = zona;
    const muestras = document.createElement('div');
    muestras.className = 'av-muestras';
    for (const color of PALETAS[zona]) {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'av-muestra';
      boton.style.background = color;
      boton.title = color;
      boton.setAttribute('aria-label', `${zona} ${color}`);
      boton.dataset.zona = zona;
      boton.dataset.color = color;
      if (opciones.zonas[zona] === color) boton.classList.add('activa');
      tinteNodos.set(`${zona}|${color}`, boton);
      boton.addEventListener('click', () => {
        opciones = { ...opciones, zonas: { ...opciones.zonas, [zona]: color } };
        for (const [clave, nodo] of tinteNodos) {
          if (clave.startsWith(`${zona}|`)) nodo.classList.toggle('activa', clave === `${zona}|${color}`);
        }
        avisar();
      });
      muestras.appendChild(boton);
    }
    fila.append(nombre, muestras);
    seccionTintes.appendChild(fila);
  }

  // --- Acciones
  const acciones = document.createElement('div');
  acciones.className = 'av-acciones';
  const botonAleatorio = document.createElement('button');
  botonAleatorio.type = 'button';
  botonAleatorio.className = 'av-boton';
  botonAleatorio.textContent = 'Aleatorio';
  botonAleatorio.addEventListener('click', () => {
    const clase = CLASES_JUGABLES[Math.floor(Math.random() * CLASES_JUGABLES.length)];
    const equipo: Partial<Record<string, string | null>> = equipoPorClase(clase);
    for (const ranura of RANURAS_EDITOR) {
      const ids = itemsPorRanura(ranura);
      if (!ids.length) continue;
      equipo[ranura] = Math.random() < 0.25 ? null : ids[Math.floor(Math.random() * ids.length)];
    }
    opciones = {
      clase,
      equipo,
      zonas: {
        piel: PALETAS.piel[Math.floor(Math.random() * PALETAS.piel.length)],
        pelo: PALETAS.pelo[Math.floor(Math.random() * PALETAS.pelo.length)],
        torso: PALETAS.torso[Math.floor(Math.random() * PALETAS.torso.length)],
        piernas: PALETAS.piernas[Math.floor(Math.random() * PALETAS.piernas.length)],
      },
    };
    render();
    avisar();
  });

  const botonReset = document.createElement('button');
  botonReset.type = 'button';
  botonReset.className = 'av-boton';
  botonReset.textContent = 'Restablecer';
  botonReset.addEventListener('click', () => {
    opciones = avatarPorDefecto();
    render();
    avisar();
  });

  const botonEntrar = document.createElement('button');
  botonEntrar.type = 'button';
  botonEntrar.className = 'av-boton principal';
  botonEntrar.textContent = 'Entrar';
  botonEntrar.addEventListener('click', alEntrar);

  acciones.append(botonAleatorio, botonReset, botonEntrar);

  const carga = document.createElement('div');
  carga.className = 'av-carga';

  const cuerpo = document.createElement('div');
  cuerpo.className = 'av-cuerpo';
  cuerpo.append(seccionClase, seccionEquipo, seccionTintes);

  const render = (): void => {
    // Reconstruye el panel (se usa al cambiar de clase o al aleatorizar).
    tarjeta.replaceChildren(titulo, pista, cuerpo, acciones, carga);
    selectClase.value = opciones.clase;
    for (const label of Array.from(seccionEquipo.querySelectorAll('label.av-campo'))) {
      const span = label.querySelector('span');
      const select = label.querySelector('select') as HTMLSelectElement | null;
      if (!span || !select) continue;
      const ranura = RANURAS_EDITOR.find((r) => nombreDeRanura(r) === span.textContent);
      if (ranura) select.value = opciones.equipo[ranura] ?? '';
    }
    for (const [clave, nodo] of tinteNodos) {
      const [zona, color] = clave.split('|');
      nodo.classList.toggle('activa', opciones.zonas[zona as 'piel' | 'pelo' | 'torso' | 'piernas'] === color);
    }
  };

  tarjeta.append(titulo, pista, cuerpo, acciones, carga);

  return {
    actualizar(nuevas) {
      opciones = { clase: nuevas.clase, equipo: { ...nuevas.equipo }, zonas: { ...nuevas.zonas } };
      render();
    },
    setEstadoCarga(texto) {
      carga.textContent = texto ?? '';
    },
    disponer() {
      contenedor.replaceChildren();
    },
  };
}
