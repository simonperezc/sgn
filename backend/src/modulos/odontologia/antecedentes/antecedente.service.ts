import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AntecedenteClinico } from '../entities/antecedente-clinico.entity';
import type { TipoAntecedente } from '../entities/enums';
import { exigirConsentimientoSalud } from '../pacientes/consentimiento-salud';
import { exigirPaciente, exigirValidos } from '../pacientes/paciente';
import {
  validarDescripcion,
  validarTipo,
  validarVigente,
} from './antecedente.validacion';

export type DatosAntecedente = Record<string, unknown>;

export interface AntecedenteVista {
  id: string;
  tipo: TipoAntecedente;
  descripcion: string;
  vigente: boolean;
  fechaRegistro: Date;
}

function aVista(antecedente: AntecedenteClinico): AntecedenteVista {
  const { id, tipo, descripcion, vigente, fechaRegistro } = antecedente;
  return { id, tipo, descripcion, vigente, fechaRegistro };
}

/** Antecedentes clínicos de un paciente (CU 14, RF-57). */
@Injectable()
export class AntecedenteService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Primero los vigentes; dentro de cada grupo, del más reciente al más antiguo. */
  async listar(clienteId: string): Promise<AntecedenteVista[]> {
    const antecedentes = await this.dataSource
      .getRepository(AntecedenteClinico)
      .find({
        where: { clienteId },
        order: { vigente: 'DESC', fechaRegistro: 'DESC' },
      });
    return antecedentes.map(aVista);
  }

  async registrar(
    negocioId: string,
    clienteId: string,
    datos: DatosAntecedente,
  ): Promise<AntecedenteVista> {
    exigirValidos('Revisá los datos del antecedente', [
      validarTipo(datos.tipo),
      validarDescripcion(datos.descripcion),
    ]);
    const em = this.dataSource.manager;
    await exigirPaciente(em, negocioId, clienteId);
    await exigirConsentimientoSalud(em, clienteId);
    return aVista(
      await this.dataSource.getRepository(AntecedenteClinico).save({
        clienteId,
        tipo: datos.tipo as TipoAntecedente,
        descripcion: (datos.descripcion as string).trim(),
        vigente: true,
      } as AntecedenteClinico),
    );
  }

  /** Corrige un antecedente o cambia su vigencia; nunca se borra. */
  async actualizar(
    negocioId: string,
    clienteId: string,
    antecedenteId: string,
    datos: DatosAntecedente,
  ): Promise<AntecedenteVista> {
    exigirValidos('Revisá los datos del antecedente', [
      'tipo' in datos ? validarTipo(datos.tipo) : null,
      'descripcion' in datos ? validarDescripcion(datos.descripcion) : null,
      'vigente' in datos ? validarVigente(datos.vigente) : null,
    ]);
    const antecedentes = this.dataSource.getRepository(AntecedenteClinico);
    const antecedente = await antecedentes.findOneBy({
      id: antecedenteId,
      clienteId,
      cliente: { negocioId },
    });
    if (!antecedente) {
      throw new NotFoundException('El antecedente no existe');
    }
    if ('tipo' in datos) {
      antecedente.tipo = datos.tipo as TipoAntecedente;
    }
    if ('descripcion' in datos) {
      antecedente.descripcion = (datos.descripcion as string).trim();
    }
    if ('vigente' in datos) {
      antecedente.vigente = datos.vigente as boolean;
    }
    return aVista(await antecedentes.save(antecedente));
  }
}
