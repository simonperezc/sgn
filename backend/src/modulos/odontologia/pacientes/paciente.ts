import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Cliente } from '../../../nucleo/entities/cliente.entity';
import type { ErrorCampo } from '../../../nucleo/negocios/negocio.validacion';

/** El paciente debe ser cliente del negocio (RNF-7, CP-S6-08). */
export async function exigirPaciente(
  em: EntityManager,
  negocioId: string,
  clienteId: string,
): Promise<Cliente> {
  const cliente = await em.findOneBy(Cliente, { id: clienteId, negocioId });
  if (!cliente) {
    throw new NotFoundException('El paciente no existe');
  }
  return cliente;
}

export function exigirValidos(
  message: string,
  errores: (ErrorCampo | null)[],
): void {
  const campos = errores.filter((error) => error !== null);
  if (campos.length > 0) {
    throw new BadRequestException({ message, campos });
  }
}
