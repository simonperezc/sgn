import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, MoreThanOrEqual } from 'typeorm';
import { ahoraEnUruguay } from '../agenda/disponibilidad';
import { AusenciaProfesional } from '../entities/ausencia-profesional.entity';
import { CierreNegocio } from '../entities/cierre-negocio.entity';
import { Negocio } from '../entities/negocio.entity';
import { Profesional } from '../entities/profesional.entity';
import type { ErrorCampo } from '../negocios/negocio.validacion';
import { esUuid } from '../profesionales/profesional.validacion';
import {
  validarDescripcion,
  validarFranjaAusencia,
  validarPeriodo,
} from './bloqueo.validacion';

export type DatosBloqueo = Record<string, unknown>;

export interface CierreVista {
  id: string;
  desde: string;
  hasta: string;
  descripcion: string | null;
}

export interface AusenciaVista {
  id: string;
  desde: string;
  hasta: string;
  /** Nulas: días completos. */
  horaInicio: string | null;
  horaFin: string | null;
  profesional: { id: string; nombre: string };
}

export interface Bloqueos {
  cierres: CierreVista[];
  ausencias: AusenciaVista[];
}

function exigirValidos(errores: (ErrorCampo | null)[]): void {
  const campos = errores.filter((error) => error !== null);
  if (campos.length > 0) {
    throw new BadRequestException({
      message: 'Revisá los datos del período',
      campos,
    });
  }
}

/**
 * Cierres del negocio y ausencias de profesionales (CU 25, RF-106). Bloquean
 * las reservas nuevas desde que se guardan; los turnos que quedan adentro no
 * cambian: se listan en "Turnos a resolver".
 */
@Injectable()
export class BloqueoService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Los vigentes y los futuros. */
  async listar(negocio: Negocio): Promise<Bloqueos> {
    const hasta = MoreThanOrEqual(ahoraEnUruguay().fecha);
    const [cierres, ausencias] = await Promise.all([
      this.dataSource.getRepository(CierreNegocio).find({
        where: { negocioId: negocio.id, hasta },
        order: { desde: 'ASC' },
      }),
      this.dataSource.getRepository(AusenciaProfesional).find({
        where: { profesional: { negocioId: negocio.id, atiende: true }, hasta },
        relations: { profesional: true },
        order: { desde: 'ASC', horaInicio: 'ASC' },
      }),
    ]);
    return {
      cierres: cierres.map((cierre) => this.vistaCierre(cierre)),
      ausencias: ausencias.map((ausencia) => this.vistaAusencia(ausencia)),
    };
  }

  async cerrar(negocio: Negocio, datos: DatosBloqueo): Promise<CierreVista> {
    exigirValidos([
      validarPeriodo(datos.desde, datos.hasta, ahoraEnUruguay().fecha),
      validarDescripcion(datos.descripcion),
    ]);
    const repositorio = this.dataSource.getRepository(CierreNegocio);
    const descripcion = ((datos.descripcion as string | null) ?? '').trim();
    const cierre = await repositorio.save(
      repositorio.create({
        negocioId: negocio.id,
        desde: datos.desde as string,
        hasta: datos.hasta as string,
        descripcion: descripcion || null,
      }),
    );
    return this.vistaCierre(cierre);
  }

  async ausentar(
    negocio: Negocio,
    datos: DatosBloqueo,
  ): Promise<AusenciaVista> {
    exigirValidos([
      esUuid(datos.profesionalId)
        ? null
        : { campo: 'profesionalId', mensaje: 'Elegí quién se ausenta' },
      validarPeriodo(datos.desde, datos.hasta, ahoraEnUruguay().fecha),
      validarFranjaAusencia(
        datos.desde,
        datos.hasta,
        datos.horaInicio,
        datos.horaFin,
      ),
    ]);
    const profesional = await this.dataSource
      .getRepository(Profesional)
      .findOneBy({
        id: datos.profesionalId as string,
        negocioId: negocio.id,
        atiende: true,
      });
    if (!profesional) {
      throw new NotFoundException('El profesional no existe o no atiende');
    }
    const repositorio = this.dataSource.getRepository(AusenciaProfesional);
    const ausencia = await repositorio.save(
      repositorio.create({
        profesionalId: profesional.id,
        desde: datos.desde as string,
        hasta: datos.hasta as string,
        horaInicio: (datos.horaInicio as string | undefined) ?? null,
        horaFin: (datos.horaFin as string | undefined) ?? null,
      }),
    );
    return this.vistaAusencia({ ...ausencia, profesional });
  }

  /** CU 25 (1s): los horarios vuelven a ofrecerse. */
  async quitarCierre(negocio: Negocio, id: string): Promise<void> {
    const { affected } = await this.dataSource
      .getRepository(CierreNegocio)
      .delete({ id, negocioId: negocio.id });
    if (!affected) {
      throw new NotFoundException('El cierre no existe');
    }
  }

  async quitarAusencia(negocio: Negocio, id: string): Promise<void> {
    const repositorio = this.dataSource.getRepository(AusenciaProfesional);
    const ausencia = await repositorio.findOneBy({
      id,
      profesional: { negocioId: negocio.id },
    });
    if (!ausencia) {
      throw new NotFoundException('La ausencia no existe');
    }
    await repositorio.delete(ausencia.id);
  }

  private vistaCierre(cierre: CierreNegocio): CierreVista {
    const { id, desde, hasta, descripcion } = cierre;
    return { id, desde, hasta, descripcion };
  }

  private vistaAusencia(ausencia: AusenciaProfesional): AusenciaVista {
    return {
      id: ausencia.id,
      desde: ausencia.desde,
      hasta: ausencia.hasta,
      horaInicio: ausencia.horaInicio?.slice(0, 5) ?? null,
      horaFin: ausencia.horaFin?.slice(0, 5) ?? null,
      profesional: {
        id: ausencia.profesional.id,
        nombre: ausencia.profesional.nombreVisible,
      },
    };
  }
}
