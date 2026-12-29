import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { Empleado } from '../entities/empleado.entity';
import { Negocio } from '../entities/negocio.entity';
import { Profesional } from '../entities/profesional.entity';
import { Usuario } from '../entities/usuario.entity';
import type { ErrorCampo } from '../negocios/negocio.validacion';
import { panelesAsignables, panelesDeEmpleado } from '../negocios/paneles';
import { marcarComoProfesional } from '../profesionales/alta-profesional';
import { exigirSinTurnosFuturos } from '../profesionales/dejar-de-atender';
import {
  normalizarCorreo,
  validarCorreo,
  validarPaneles,
} from './empleado.validacion';

export type DatosEmpleado = Record<string, unknown>;

export interface EmpleadoVista {
  id: string;
  nombre: string;
  correo: string;
  /** Nulo: usa los paneles por defecto del negocio (RF-54). */
  paneles: string[] | null;
  /** Los paneles que ve en este momento. */
  panelesEfectivos: string[];
}

export interface PanelEmpleados {
  panelesAsignables: string[];
  panelesDefecto: string[];
  empleados: EmpleadoVista[];
}

const VIOLACION_UNICA = '23505';

function invalido(campos: ErrorCampo[]): BadRequestException {
  return new BadRequestException({ message: 'Revisá los datos', campos });
}

/** Ordena según la plantilla y descarta repetidos. */
function ordenar(paneles: string[], asignables: string[]): string[] {
  return asignables.filter((panel) => paneles.includes(panel));
}

/** Panel de empleados (CU 13): solo el dueño del negocio. */
@Injectable()
export class EmpleadoService {
  constructor(
    @InjectRepository(Empleado)
    private readonly empleados: Repository<Empleado>,
    @InjectRepository(Usuario)
    private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Negocio)
    private readonly negocios: Repository<Negocio>,
  ) {}

  async panel(negocio: Negocio): Promise<PanelEmpleados> {
    const empleados = await this.empleados.find({
      where: { negocioId: negocio.id },
      relations: { usuario: true },
    });
    return {
      panelesAsignables: panelesAsignables(negocio.plantilla),
      panelesDefecto: panelesDeEmpleado(
        negocio.plantilla,
        null,
        negocio.panelesEmpleadoDefecto,
      ),
      empleados: empleados
        .map((empleado) => this.vista(negocio, empleado))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    };
  }

  /**
   * Agrega como empleado a un usuario ya registrado, por su correo (RF-52).
   * Sin paneles propios recibe los por defecto (CP-S5-07).
   */
  async agregar(
    negocio: Negocio,
    datos: DatosEmpleado,
  ): Promise<EmpleadoVista> {
    const asignables = panelesAsignables(negocio.plantilla);
    const conPaneles = datos.paneles !== undefined && datos.paneles !== null;
    const errores = [
      validarCorreo(datos.correo),
      conPaneles ? validarPaneles(datos.paneles, asignables) : null,
    ].filter((error): error is ErrorCampo => error !== null);
    if (errores.length > 0) {
      throw invalido(errores);
    }

    const usuario = await this.usuarios
      .createQueryBuilder('usuario')
      .where('LOWER(usuario.correo) = :correo', {
        correo: normalizarCorreo(datos.correo as string),
      })
      .orderBy('usuario.creadoEn', 'ASC')
      .getOne();
    if (!usuario) {
      // CU 13, 3a: el perfil local se crea en el primer ingreso a la app.
      throw new NotFoundException({
        message:
          'No hay una cuenta con ese correo. Pedile que se registre en el sistema e ingrese una vez, y volvé a intentarlo.',
        motivo: 'CUENTA_INEXISTENTE',
      });
    }
    if (usuario.id === negocio.propietarioId) {
      throw new ConflictException({
        message: 'Ese es tu correo: ya sos el dueño del negocio.',
        motivo: 'ES_EL_DUENO',
      });
    }

    try {
      const empleado = await this.empleados.manager.transaction(async (em) => {
        const creado = await em.save(
          em.create(Empleado, {
            negocioId: negocio.id,
            usuarioId: usuario.id,
            paneles: conPaneles
              ? ordenar(datos.paneles as string[], asignables)
              : null,
          }),
        );
        // RF-101: queda marcado como quien atiende turnos (CP-S6-54).
        await marcarComoProfesional(em, negocio.id, usuario);
        return creado;
      });
      return this.vista(negocio, { ...empleado, usuario });
    } catch (error) {
      // CP-S5-05: el vínculo es único por negocio y usuario.
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === VIOLACION_UNICA
      ) {
        throw new ConflictException({
          message: 'Esa persona ya es empleada del negocio.',
          motivo: 'YA_ES_EMPLEADO',
        });
      }
      throw error;
    }
  }

  /** Paneles individuales (RF-55); con `null` vuelve a los por defecto. */
  async cambiarPaneles(
    negocio: Negocio,
    empleadoId: string,
    datos: DatosEmpleado,
  ): Promise<EmpleadoVista> {
    const asignables = panelesAsignables(negocio.plantilla);
    if (!('paneles' in datos)) {
      throw invalido([
        { campo: 'paneles', mensaje: 'Indicá los paneles del empleado' },
      ]);
    }
    if (datos.paneles !== null) {
      const error = validarPaneles(datos.paneles, asignables);
      if (error) {
        throw invalido([error]);
      }
    }
    const empleado = await this.buscar(negocio, empleadoId);
    empleado.paneles =
      datos.paneles === null
        ? null
        : ordenar(datos.paneles as string[], asignables);
    await this.empleados.save(empleado);
    return this.vista(negocio, empleado);
  }

  /** Permisos por defecto del negocio (RF-54). */
  async cambiarPanelesDefecto(
    negocio: Negocio,
    datos: DatosEmpleado,
  ): Promise<PanelEmpleados> {
    const asignables = panelesAsignables(negocio.plantilla);
    const error = validarPaneles(datos.paneles, asignables);
    if (error) {
      throw invalido([error]);
    }
    negocio.panelesEmpleadoDefecto = ordenar(
      datos.paneles as string[],
      asignables,
    );
    await this.negocios.update(negocio.id, {
      panelesEmpleadoDefecto: negocio.panelesEmpleadoDefecto,
    });
    return this.panel(negocio);
  }

  /**
   * Baja del empleado (RF-53): borra el vínculo y pierde el acceso al
   * instante (CP-S5-19). Los turnos y clientes del negocio no cambian. Como
   * profesional solo deja de atender: su registro se conserva (RF-101). Con
   * turnos futuros se rechaza hasta resolverlos (RF-107).
   */
  async quitar(negocio: Negocio, empleadoId: string): Promise<void> {
    const empleado = await this.buscar(negocio, empleadoId);
    await this.empleados.manager.transaction(async (em) => {
      const profesional = await em.findOneBy(Profesional, {
        negocioId: negocio.id,
        usuarioId: empleado.usuarioId,
      });
      if (profesional?.atiende) {
        await exigirSinTurnosFuturos(em, profesional);
        await em.update(Profesional, profesional.id, { atiende: false });
      }
      await em.delete(Empleado, empleado.id);
    });
  }

  private async buscar(
    negocio: Negocio,
    empleadoId: string,
  ): Promise<Empleado> {
    const empleado = await this.empleados.findOne({
      where: { id: empleadoId, negocioId: negocio.id },
      relations: { usuario: true },
    });
    if (!empleado) {
      throw new NotFoundException('El empleado no existe');
    }
    return empleado;
  }

  private vista(negocio: Negocio, empleado: Empleado): EmpleadoVista {
    return {
      id: empleado.id,
      nombre: empleado.usuario.nombre,
      correo: empleado.usuario.correo,
      paneles: empleado.paneles,
      panelesEfectivos: panelesDeEmpleado(
        negocio.plantilla,
        empleado.paneles,
        negocio.panelesEmpleadoDefecto,
      ),
    };
  }
}
