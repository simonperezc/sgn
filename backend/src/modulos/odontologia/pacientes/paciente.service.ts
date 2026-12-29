import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ConsentimientoService } from '../../../consentimiento/consentimiento.service';
import { ConsentimientoInformado } from '../../../consentimiento/entities/consentimiento-informado.entity';
import { DestinatarioPolitica } from '../../../consentimiento/entities/politica-privacidad.entity';
import { Cliente } from '../../../nucleo/entities/cliente.entity';
import { Usuario } from '../../../nucleo/entities/usuario.entity';
import {
  AntecedenteService,
  type AntecedenteVista,
} from '../antecedentes/antecedente.service';
import {
  TratamientoService,
  type TratamientoResumen,
} from '../tratamientos/tratamiento.service';
import { fechaConsentimientoSalud } from './consentimiento-salud';
import { exigirPaciente, exigirValidos } from './paciente';

export interface PacienteResumen {
  id: string;
  nombre: string;
}

export interface FichaOdontologica extends PacienteResumen {
  /** Cuándo consintió el registro de sus datos de salud; nulo si falta. */
  consentimientoSalud: Date | null;
  antecedentes: AntecedenteVista[];
  tratamientos: TratamientoResumen[];
}

/** Pacientes del consultorio y su ficha odontológica (CU 14, pasos 1 y 2). */
@Injectable()
export class PacienteService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly antecedentes: AntecedenteService,
    private readonly tratamientos: TratamientoService,
    private readonly consentimientos: ConsentimientoService,
  ) {}

  /** Solo id y nombre: el teléfono y las notas son del panel de clientes. */
  async listar(negocioId: string): Promise<PacienteResumen[]> {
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
    const em = this.dataSource.manager;
    const { id, nombre } = await exigirPaciente(em, negocioId, clienteId);
    return {
      id,
      nombre,
      consentimientoSalud: await fechaConsentimientoSalud(em, id),
      antecedentes: await this.antecedentes.listar(id),
      tratamientos: await this.tratamientos.listar(negocioId, id),
    };
  }

  /**
   * El paciente dio su consentimiento en persona: queda registrado con la
   * versión vigente de la cláusula, la fecha y quién lo registró (RF-80).
   */
  async registrarConsentimiento(
    negocioId: string,
    clienteId: string,
    aceptado: unknown,
    idIAM: string,
  ): Promise<{ consentimientoSalud: Date }> {
    exigirValidos('Revisá el consentimiento', [
      aceptado === true
        ? null
        : {
            campo: 'aceptado',
            mensaje: 'Confirmá que el paciente dio su consentimiento',
          },
    ]);
    const politica = await this.consentimientos.obtenerPoliticaVigente(
      DestinatarioPolitica.CLIENTE,
    );
    return this.dataSource.transaction(async (em) => {
      await exigirPaciente(em, negocioId, clienteId);
      const anterior = await fechaConsentimientoSalud(em, clienteId);
      if (anterior) {
        return { consentimientoSalud: anterior };
      }
      const quien = await em.findOneByOrFail(Usuario, { idIAM });
      await em.save(
        em.create(ConsentimientoInformado, {
          politicaId: politica.id,
          clienteId,
          registradoPorId: quien.id,
        }),
      );
      return {
        consentimientoSalud: (await fechaConsentimientoSalud(
          em,
          clienteId,
        )) as Date,
      };
    });
  }
}
