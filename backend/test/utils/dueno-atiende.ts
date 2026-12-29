import {
  EventSubscriber,
  type EntityManager,
  type EntitySubscriberInterface,
  type InsertEvent,
} from 'typeorm';
import { Negocio } from '../../src/nucleo/entities/negocio.entity';
import { Profesional } from '../../src/nucleo/entities/profesional.entity';
import { Turno } from '../../src/nucleo/entities/turno.entity';
import { Usuario } from '../../src/nucleo/entities/usuario.entity';
import { marcarComoProfesional } from '../../src/nucleo/profesionales/alta-profesional';

/** Profesional del dueño de un negocio guardado en una prueba. */
export async function profesionalDelDueno(
  em: EntityManager,
  negocioId: string,
): Promise<Profesional> {
  const negocio = await em.findOneByOrFail(Negocio, { id: negocioId });
  return em.findOneByOrFail(Profesional, {
    negocioId,
    usuarioId: negocio.propietarioId,
  });
}

/**
 * Solo para pruebas: lo que en la app hacen el alta de negocio y la reserva.
 * Al guardar un negocio directo en la base, su dueño atiende turnos; un turno
 * sin profesional queda en la agenda del dueño.
 */
@EventSubscriber()
export class DuenoAtiende implements EntitySubscriberInterface {
  async afterInsert(evento: InsertEvent<unknown>): Promise<void> {
    if (evento.metadata.target !== Negocio) return;
    const negocio = evento.entity as Negocio;
    const dueno = await evento.manager.findOneByOrFail(Usuario, {
      id: negocio.propietarioId,
    });
    await marcarComoProfesional(evento.manager, negocio.id, dueno);
  }

  async beforeInsert(evento: InsertEvent<unknown>): Promise<void> {
    if (evento.metadata.target !== Turno) return;
    const turno = evento.entity as Turno;
    if (!turno.profesionalId && turno.negocioId) {
      const profesional = await profesionalDelDueno(
        evento.manager,
        turno.negocioId,
      );
      turno.profesionalId = profesional.id;
    }
  }
}
