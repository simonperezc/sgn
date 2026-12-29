import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ConsentimientoInformado } from '../../../consentimiento/entities/consentimiento-informado.entity';
import { EstadoConsentimiento } from '../../../consentimiento/entities/estado-consentimiento';
import {
  DestinatarioPolitica,
  PoliticaPrivacidad,
} from '../../../consentimiento/entities/politica-privacidad.entity';

/** Primera versión de la cláusula de clientes que menciona los datos de salud. */
const VERSION_DATOS_DE_SALUD = '1.1';

/**
 * Fecha en que el paciente consintió el registro de sus datos de salud: aceptó
 * la versión 1.1 de la cláusula, o una posterior, al reservar por la web o el
 * bot, o el negocio registró que lo dio. Una aceptación de la 1.0 no alcanza.
 */
export async function fechaConsentimientoSalud(
  em: EntityManager,
  clienteId: string,
): Promise<Date | null> {
  // Se compara en la base: una fecha de JavaScript pierde los microsegundos que
  // separan a dos versiones publicadas en la misma corrida de migraciones.
  const consentimiento = await em
    .createQueryBuilder(ConsentimientoInformado, 'consentimiento')
    .innerJoin('consentimiento.politica', 'politica')
    .innerJoin(
      PoliticaPrivacidad,
      'minima',
      'minima.destinatario = politica.destinatario AND minima.version = :version',
      { version: VERSION_DATOS_DE_SALUD },
    )
    .where('consentimiento.clienteId = :clienteId', { clienteId })
    .andWhere('consentimiento.estado = :estado', {
      estado: EstadoConsentimiento.ACEPTADO,
    })
    .andWhere('politica.destinatario = :destinatario', {
      destinatario: DestinatarioPolitica.CLIENTE,
    })
    .andWhere('politica.vigenteDesde >= minima.vigenteDesde')
    .orderBy('consentimiento.fechaHora', 'ASC')
    .getOne();
  return consentimiento?.fechaHora ?? null;
}

export async function exigirConsentimientoSalud(
  em: EntityManager,
  clienteId: string,
): Promise<void> {
  if (!(await fechaConsentimientoSalud(em, clienteId))) {
    throw new ConflictException({
      message:
        'Falta registrar el consentimiento del paciente para guardar sus datos de salud',
      motivo: 'SIN_CONSENTIMIENTO',
    });
  }
}
