import {
  avanzarCronometro,
  arrancarCronometro,
  detenerCronometro,
  formatearTiempo,
  guardarRecord,
  leerOpcionesDeUrl,
  leerRecord,
  nuevoCronometro,
  pausarCronometro,
  reanudarCronometro,
} from './estado';

let ok = 0;
let total = 0;

function assert(condicion: boolean, mensaje: string): void {
  total++;
  if (!condicion) throw new Error(`FALLO: ${mensaje}`);
  ok++;
  console.log(`ok ${total} - ${mensaje}`);
}

function almacenSimulado(): Pick<Storage, 'getItem' | 'setItem'> {
  const datos = new Map<string, string>();
  return {
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => {
      datos.set(clave, valor);
    },
  };
}

function main(): void {
  const cronometro = nuevoCronometro();
  assert(cronometro.fase === 'listo' && cronometro.ms === 0, 'el cronómetro nace listo y a cero');

  avanzarCronometro(cronometro, 500);
  assert(cronometro.ms === 0, 'en listo no avanza aunque pase el tiempo');

  arrancarCronometro(cronometro);
  avanzarCronometro(cronometro, 500);
  assert(cronometro.fase === 'corriendo' && cronometro.ms === 500, 'al arrancar suma el delta');

  pausarCronometro(cronometro);
  avanzarCronometro(cronometro, 800);
  assert(cronometro.ms === 500, 'en pausa no suma');

  reanudarCronometro(cronometro);
  avanzarCronometro(cronometro, 250);
  assert(cronometro.ms === 750, 'al reanudar sigue sumando');

  detenerCronometro(cronometro);
  avanzarCronometro(cronometro, 900);
  assert(cronometro.fase === 'detenido' && cronometro.ms === 750, 'detenido no vuelve a sumar');

  detenerCronometro(cronometro);
  assert(cronometro.ms === 750, 'detener dos veces no altera el tiempo');

  assert(formatearTiempo(0) === '00:00.00', 'formatea cero');
  assert(formatearTiempo(61234) === '01:01.23', 'formatea minutos, segundos y centésimas');
  assert(formatearTiempo(3599999).startsWith('59:59'), 'formatea cerca de una hora');

  const almacen = almacenSimulado();
  assert(leerRecord(almacen, 15) === null, 'sin récord devuelve null');
  assert(guardarRecord(almacen, 90000, 15), 'el primer tiempo es récord');
  assert(leerRecord(almacen, 15) === 90000, 'el récord se lee');
  assert(!guardarRecord(almacen, 95000, 15), 'un tiempo peor no es récord');
  assert(leerRecord(almacen, 15) === 90000, 'el récord no empeora');
  assert(guardarRecord(almacen, 80000, 15), 'un tiempo mejor sí es récord');
  assert(leerRecord(almacen, 19) === null, 'cada tamaño tiene su propio récord');
  assert(guardarRecord(almacen, 100000, 19), 'el récord del otro tamaño es independiente');

  const porDefecto = leerOpcionesDeUrl('');
  assert(porDefecto.tamano === 15, 'sin URL el tamaño es 15');
  assert(Number.isInteger(porDefecto.semilla) && porDefecto.semilla >= 0 && porDefecto.semilla <= 0xffffffff, 'la semilla por defecto es de 32 bits');

  const conParametros = leerOpcionesDeUrl('?seed=42&size=19');
  assert(conParametros.semilla === 42 && conParametros.tamano === 19, 'lee semilla y tamaño de la URL');

  assert(leerOpcionesDeUrl('?size=7').tamano === 15, 'un tamaño demasiado pequeño se acota a 15');
  assert(leerOpcionesDeUrl('?size=200').tamano === 31, 'un tamaño enorme se acota a 31');
  assert(leerOpcionesDeUrl('?size=18').tamano === 19, 'un tamaño par sube al impar siguiente');

  console.log(`${ok}/${total} ok`);
}

main();
