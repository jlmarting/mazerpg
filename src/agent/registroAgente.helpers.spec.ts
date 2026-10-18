import { RegistroAgente } from './registroAgente';

declare const process: { exit(codigo: number): void };

let fallos = 0;
function assert(cond: boolean, msg: string): void {
  if (!cond) { console.error(`FALLO ${msg}`); fallos++; } else console.log(`PASS ${msg}`);
}
function igual(a: unknown, b: unknown, msg: string): void {
  assert(JSON.stringify(a) === JSON.stringify(b), `${msg} (esperado ${JSON.stringify(b)}, recibido ${JSON.stringify(a)})`);
}

const r = new RegistroAgente(3);
igual(r.ultimoSeq, 0, 'seq inicial 0');
igual(r.snapshot(), [], 'snapshot inicial vacío');

const e1 = r.registrar('combate', { dano: 3 }, 1000);
igual(e1.seq, 1, 'primer evento seq 1');
igual(e1.t, 1000, 'timestamp preservado');
igual(e1.tipo, 'combate', 'tipo preservado');

r.registrar('botin', { items: [{ id: 'pocion_vida', cantidad: 1 }] }, 1001);
r.registrar('combate', { dano: 5 }, 1002);
r.registrar('combate', { dano: 7 }, 1003);

igual(r.snapshot().length, 3, 'ring buffer acota a 3');
igual(r.snapshot()[0].seq, 2, 'el más antiguo se descarta');
igual(r.ultimoSeq, 4, 'ultimoSeq sigue al total registrado');
igual(r.desde(2).map((e) => e.seq), [3, 4], 'desde(seq) filtra posteriores');
igual(r.desde(4), [], 'desde(ultimo) no devuelve nada');

const copia = r.snapshot();
copia[1].datos.dano = 999;
igual(r.snapshot()[1].datos.dano, 5, 'snapshot devuelve copia de datos');

const r2 = new RegistroAgente();
for (let i = 0; i < 150; i++) r2.registrar('x', { i });
igual(r2.snapshot().length, 100, 'límite por defecto 100');
igual(r2.snapshot()[0].datos.i, 50, 'conserva los últimos 100');

console.log(fallos === 0 ? '\nregistroAgente OK' : `\n${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
