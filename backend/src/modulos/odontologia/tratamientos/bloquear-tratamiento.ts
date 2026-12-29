import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Tratamiento } from '../entities/tratamiento.entity';

/**
 * Busca el tratamiento en el negocio (RNF-7) y lo bloquea: dos cambios a la
 * vez en sus sesiones o en su presupuesto se resuelven uno después del otro.
 */
export async function bloquearTratamiento(
  em: EntityManager,
  negocioId: string,
  id: string,
): Promise<Tratamiento> {
  const tratamiento = await em.findOne(Tratamiento, {
    where: { id, cliente: { negocioId } },
    relations: { cliente: true },
    lock: { mode: 'pessimistic_write', tables: ['tratamiento'] },
  });
  if (!tratamiento) {
    throw new NotFoundException('El tratamiento no existe');
  }
  return tratamiento;
}
