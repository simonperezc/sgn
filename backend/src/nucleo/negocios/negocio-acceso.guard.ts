import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { RequestConIdentidad } from '../../auth/cognito-auth.guard';
import { Negocio } from '../entities/negocio.entity';
import { Empleado } from '../entities/empleado.entity';
import { Profesional } from '../entities/profesional.entity';
import { Plantilla } from '../entities/enums';
import { panelesDeEmpleado, panelesPorPlantilla } from './paneles';

/** Cómo accede el usuario al negocio: como dueño o como empleado (RNF-6). */
export interface AccesoNegocio {
  rol: 'DUENO' | 'EMPLEADO';
  /** Paneles que puede usar: todos los de la plantilla si es el dueño. */
  paneles: string[];
  /**
   * Empleado que atiende turnos: id de su profesional, porque solo ve y
   * gestiona su agenda (RF-105). Sin definir para el dueño y para los
   * empleados que no atienden, que ven todas.
   */
  agendaPropia?: string;
}

export type RequestConNegocio = RequestConIdentidad & {
  negocio?: Negocio;
  acceso?: AccesoNegocio;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CLAVE_PANELES = 'paneles-empleado';

/**
 * Abre una ruta a los empleados que tengan alguno de estos paneles (RF-55).
 * Sin paneles, a cualquier empleado del negocio. Una ruta sin este decorador
 * es solo del dueño: lo nuevo queda cerrado por defecto.
 */
export const PermitirEmpleados = (...paneles: string[]) =>
  SetMetadata(CLAVE_PANELES, paneles);

/**
 * Aislamiento entre negocios y permisos por panel (RNF-6, RNF-7): se usa
 * después de CognitoAuthGuard en las rutas /negocios/:negocioId. Entra el
 * dueño y, en las rutas abiertas con @PermitirEmpleados, el empleado con el
 * panel correspondiente. Los permisos se leen en cada petición (CP-S5-13):
 * un cambio o una baja rige aunque la sesión siga vigente.
 */
@Injectable()
export class NegocioAccesoGuard implements CanActivate {
  constructor(
    @InjectRepository(Negocio)
    private readonly negocios: Repository<Negocio>,
    @InjectRepository(Empleado)
    private readonly empleados: Repository<Empleado>,
    @InjectRepository(Profesional)
    private readonly profesionales: Repository<Profesional>,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestConNegocio>();
    const negocioId = request.params.negocioId;
    if (typeof negocioId !== 'string' || !UUID.test(negocioId)) {
      throw new NotFoundException('El negocio no existe');
    }

    const negocio = await this.negocios.findOne({
      where: { id: negocioId },
      relations: { propietario: true },
    });
    if (!negocio) {
      throw new NotFoundException('El negocio no existe');
    }
    const idIAM = request.identidad?.idIAM;
    if (negocio.propietario.idIAM === idIAM) {
      request.negocio = negocio;
      request.acceso = {
        rol: 'DUENO',
        paneles: panelesPorPlantilla(negocio.plantilla),
      };
      return true;
    }

    const empleado = idIAM
      ? await this.empleados.findOne({
          where: { negocioId: negocio.id, usuario: { idIAM } },
        })
      : null;
    if (!empleado) {
      throw new ForbiddenException('No tenés acceso a este negocio');
    }
    const paneles = panelesDeEmpleado(
      negocio.plantilla,
      empleado.paneles,
      negocio.panelesEmpleadoDefecto,
    );
    const permitidos = this.reflector.getAllAndOverride<string[] | undefined>(
      CLAVE_PANELES,
      [context.getHandler(), context.getClass()],
    );
    if (!permitidos) {
      throw new ForbiddenException(
        'Solo el dueño del negocio puede hacer esta acción',
      );
    }
    if (
      permitidos.length > 0 &&
      !permitidos.some((panel) => paneles.includes(panel))
    ) {
      throw new ForbiddenException('No tenés permiso para este panel');
    }

    const profesional = await this.profesionales.findOneBy({
      negocioId: negocio.id,
      usuarioId: empleado.usuarioId,
      atiende: true,
    });
    request.negocio = negocio;
    request.acceso = {
      rol: 'EMPLEADO',
      paneles,
      agendaPropia: profesional?.id,
    };
    return true;
  }
}

/** Inyecta en el controlador cómo accede el usuario (dueño o empleado). */
export const AccesoActual = createParamDecorator(
  (_dato: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<RequestConNegocio>().acceso,
);

/** Inyecta en el controlador el negocio que validó NegocioAccesoGuard. */
export const NegocioActual = createParamDecorator(
  (_dato: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<RequestConNegocio>().negocio,
);

const CLAVE_PLANTILLA = 'plantilla-requerida';

/** Marca una ruta como exclusiva de un módulo de rubro (RF-85, RNF-25). */
export const RequierePlantilla = (plantilla: Plantilla) =>
  SetMetadata(CLAVE_PLANTILLA, plantilla);

/** Rechaza los recursos de un módulo que la plantilla del negocio no habilita. */
@Injectable()
export class PlantillaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requerida = this.reflector.getAllAndOverride<Plantilla | undefined>(
      CLAVE_PLANTILLA,
      [context.getHandler(), context.getClass()],
    );
    const { negocio } = context.switchToHttp().getRequest<RequestConNegocio>();
    if (requerida && negocio?.plantilla !== requerida) {
      throw new ForbiddenException(
        'Este módulo no está habilitado para el negocio',
      );
    }
    return true;
  }
}
