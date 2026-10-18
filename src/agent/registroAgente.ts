export interface EventoAgente {
  seq: number;
  t: number;
  tipo: string;
  datos: Record<string, unknown>;
}

export const LIMITE_EVENTOS_AGENTE = 100;

/**
 * Ring buffer de eventos para el jugador agéntico (instrumentación de solo
 * lectura). Puro: sin DOM, sin dependencias. `seq` es monótono y permite que
 * un consumidor pida solo lo nuevo con `desde(seq)`.
 */
export class RegistroAgente {
  private readonly eventos: EventoAgente[] = [];
  private seq = 0;

  constructor(private readonly limite: number = LIMITE_EVENTOS_AGENTE) {}

  get ultimoSeq(): number {
    return this.seq;
  }

  registrar(tipo: string, datos: Record<string, unknown> = {}, ahora: number = Date.now()): EventoAgente {
    const evento: EventoAgente = { seq: ++this.seq, t: ahora, tipo, datos: { ...datos } };
    this.eventos.push(evento);
    if (this.eventos.length > this.limite) this.eventos.splice(0, this.eventos.length - this.limite);
    return evento;
  }

  desde(seq: number): EventoAgente[] {
    return this.eventos
      .filter((e) => e.seq > seq)
      .map((e) => ({ ...e, datos: { ...e.datos } }));
  }

  snapshot(): EventoAgente[] {
    return this.desde(0);
  }
}
