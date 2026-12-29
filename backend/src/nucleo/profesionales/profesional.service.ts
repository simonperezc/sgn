import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { Empleado } from '../entities/empleado.entity';
import { Negocio } from '../entities/negocio.entity';
import { Profesional } from '../entities/profesional.entity';
import { Servicio } from '../entities/servicio.entity';
import {
  normalizarHorario,
  validarHorario,
  type ErrorCampo,
  type HorarioDisponible,
} from '../negocios/negocio.validacion';
import { porIncorporacion } from '../agenda/agenda-profesionales';
import { exigirSinTurnosFuturos } from './dejar-de-atender';
import {
  esUuid,
  validarNombreVisible,
  validarServicioIds,
  validarSiNo,
} from './profesional.validacion';

export type DatosProfesional = Record<string, unknown>;

export interface ProfesionalVista {
  id: string;
  /** Nombre de la cuenta: solo para el dueño, nunca para los clientes. */
  nombre: string;
  nombreVisible: string;
  esDueno: boolean;
  atiende: boolean;
  todosLosServicios: boolean;
  /** Servicios activos elegidos; vacío si realiza todos. */
  servicioIds: string[];
  /** Horario propio (RF-103); nulo: sigue el del servicio o el del negocio. */
  horario: HorarioDisponible | null;
}

function invalido(campos: ErrorCampo[]): BadRequestException {
  return new BadRequestException({
    message: 'Revisá los datos del profesional',
    campos,
  });
}

/** Profesionales del negocio (CU 24, RF-101): solo los gestiona el dueño. */
@Injectable()
export class ProfesionalService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Integrantes actuales del negocio, atiendan o no: primero el dueño y
   * después por orden de incorporación. Con `servicioId`, solo los que
   * atienden y realizan ese servicio.
   */
  async listar(
    negocio: Negocio,
    servicioId?: unknown,
  ): Promise<ProfesionalVista[]> {
    const integrantes = (
      await this.integrantes(this.dataSource.manager, negocio)
    ).map((profesional) => this.vista(negocio, profesional));
    if (servicioId === undefined) {
      return integrantes;
    }
    const existe =
      esUuid(servicioId) &&
      (await this.dataSource.getRepository(Servicio).existsBy({
        id: servicioId,
        negocioId: negocio.id,
        activo: true,
      }));
    if (!existe) {
      throw new NotFoundException('El servicio no existe');
    }
    return integrantes.filter(
      (profesional) =>
        profesional.atiende &&
        (profesional.todosLosServicios ||
          profesional.servicioIds.includes(servicioId)),
    );
  }

  /** Marca quién atiende, su nombre visible y los servicios que realiza. */
  async actualizar(
    negocio: Negocio,
    profesionalId: string,
    datos: DatosProfesional,
  ): Promise<ProfesionalVista> {
    const eligeAlgunos = datos.todosLosServicios === false;
    const errores = [
      'atiende' in datos ? validarSiNo('atiende', datos.atiende) : null,
      'nombreVisible' in datos
        ? validarNombreVisible(datos.nombreVisible)
        : null,
      'todosLosServicios' in datos
        ? validarSiNo('todosLosServicios', datos.todosLosServicios)
        : null,
      eligeAlgunos ? validarServicioIds(datos.servicioIds) : null,
      'horario' in datos && datos.horario !== null
        ? validarHorario(
            datos.horario,
            'horario',
            'Definí al menos un día de atención del profesional',
          )
        : null,
    ].filter((error) => error !== null);
    if (errores.length > 0) {
      throw invalido(errores);
    }

    return this.dataSource.transaction(async (em) => {
      const profesional = (await this.integrantes(em, negocio)).find(
        ({ id }) => id === profesionalId,
      );
      if (!profesional) {
        throw new NotFoundException('El profesional no existe');
      }
      if (datos.atiende === false && profesional.atiende) {
        await exigirSinTurnosFuturos(em, profesional);
      }
      if ('atiende' in datos) {
        profesional.atiende = datos.atiende as boolean;
      }
      if ('nombreVisible' in datos) {
        profesional.nombreVisible = (datos.nombreVisible as string).trim();
      }
      if (eligeAlgunos) {
        profesional.todosLosServicios = false;
        profesional.servicios = await this.serviciosElegidos(
          em,
          negocio.id,
          datos.servicioIds as string[],
        );
      } else if (datos.todosLosServicios === true) {
        profesional.todosLosServicios = true;
        profesional.servicios = [];
      }
      // Rige para las reservas nuevas: los turnos ya agendados no cambian (CP-S6-71).
      if ('horario' in datos) {
        profesional.horario =
          datos.horario === null
            ? null
            : normalizarHorario(datos.horario as HorarioDisponible);
      }
      return this.vista(negocio, await em.save(profesional));
    });
  }

  /** El dueño y los empleados vinculados; quien se dio de baja no figura. */
  private async integrantes(
    em: EntityManager,
    negocio: Negocio,
  ): Promise<Profesional[]> {
    const empleados = await em.find(Empleado, {
      select: { id: true, usuarioId: true },
      where: { negocioId: negocio.id },
    });
    const profesionales = await em.find(Profesional, {
      where: {
        negocioId: negocio.id,
        usuarioId: In([
          negocio.propietarioId,
          ...empleados.map((empleado) => empleado.usuarioId),
        ]),
      },
      relations: { usuario: true, servicios: true },
    });
    return porIncorporacion(negocio, profesionales);
  }

  private async serviciosElegidos(
    em: EntityManager,
    negocioId: string,
    servicioIds: string[],
  ): Promise<Servicio[]> {
    const ids = [...new Set(servicioIds.map((id) => id.toLowerCase()))];
    const servicios = await em.findBy(Servicio, {
      id: In(ids),
      negocioId,
      activo: true,
    });
    if (servicios.length !== ids.length) {
      throw invalido([
        {
          campo: 'servicioIds',
          mensaje: 'Alguno de los servicios elegidos no existe',
        },
      ]);
    }
    return servicios;
  }

  private vista(negocio: Negocio, profesional: Profesional): ProfesionalVista {
    return {
      id: profesional.id,
      nombre: profesional.usuario.nombre,
      nombreVisible: profesional.nombreVisible,
      esDueno: profesional.usuarioId === negocio.propietarioId,
      atiende: profesional.atiende,
      todosLosServicios: profesional.todosLosServicios,
      servicioIds: profesional.servicios
        .filter((servicio) => servicio.activo)
        .map((servicio) => servicio.id),
      horario: profesional.horario,
    };
  }
}
