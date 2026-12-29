import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Cliente } from '../../../nucleo/entities/cliente.entity';
import type { ErrorCampo } from '../../../nucleo/negocios/negocio.validacion';
import { AntecedenteClinico } from '../entities/antecedente-clinico.entity';
import type { TipoAntecedente } from '../entities/enums';
import {
  validarDescripcion,
  validarTipo,
  validarVigente,
} from './antecedente.validacion';

export type DatosAntecedente = Record<string, unknown>;

export interface PacienteResumen {
  id: string;
  nombre: string;
}

export interface AntecedenteVista {
  id: string;
  tipo: TipoAntecedente;
  descripcion: string;
  vigente: boolean;
  fechaRegistro: Date;
}

export interface FichaOdontologica extends PacienteResumen {
  /** Primero los vigentes; dentro de cada grupo, del más reciente al más antiguo. */
  antecedentes: AntecedenteVista[];
}

function aVista(antecedente: AntecedenteClinico): AntecedenteVista {
  const { id, tipo, descripcion, vigente, fechaRegistro } = antecedente;
  return { id, tipo, descripcion, vigente, fechaRegistro };
}

function exigirValidos(errores: (ErrorCampo | null)[]): void {
  const campos = errores.filter((error) => error !== null);
  if (campos.length > 0) {
    throw new BadRequestException({
      message: 'Revisá los datos del antecedente',
      campos,
    });
  }
}

/** Ficha odontológica del paciente y sus antecedentes clínicos (CU 14, RF-57). */
@Injectable()
export class AntecedenteService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Solo id y nombre: el teléfono y las notas son del panel de clientes. */
  async pacientes(negocioId: string): Promise<PacienteResumen[]> {
    return this.dataSource.getRepository(Cliente).find({
      select: { id: true, nombre: true },
      where: { negocioId },
      order: { nombre: 'ASC' },
    });
  }

  async ficha(
    negocioId: string,
    clienteId: string,
  ): Promise<FichaOdontologica> {
    const { id, nombre } = await this.paciente(negocioId, clienteId);
    const antecedentes = await this.dataSource
      .getRepository(AntecedenteClinico)
      .find({
        where: { clienteId },
        order: { vigente: 'DESC', fechaRegistro: 'DESC' },
      });
    return { id, nombre, antecedentes: antecedentes.map(aVista) };
  }

  async registrar(
    negocioId: string,
    clienteId: string,
    datos: DatosAntecedente,
  ): Promise<AntecedenteVista> {
    exigirValidos([
      validarTipo(datos.tipo),
      validarDescripcion(datos.descripcion),
    ]);
    await this.paciente(negocioId, clienteId);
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
    exigirValidos([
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

  /** El paciente debe ser cliente del negocio (RNF-7, CP-S6-08). */
  private async paciente(
    negocioId: string,
    clienteId: string,
  ): Promise<Cliente> {
    const cliente = await this.dataSource
      .getRepository(Cliente)
      .findOneBy({ id: clienteId, negocioId });
    if (!cliente) {
      throw new NotFoundException('El paciente no existe');
    }
    return cliente;
  }
}
