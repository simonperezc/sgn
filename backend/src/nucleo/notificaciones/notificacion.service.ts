import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { enLaAgendaDe } from '../agenda/agenda-profesionales';
import { Negocio } from '../entities/negocio.entity';
import { Notificacion } from '../entities/notificacion.entity';
import { TipoNotificacion } from '../entities/enums';

export interface NotificacionVista {
  id: string;
  tipo: TipoNotificacion;
  leida: boolean;
  creadaEn: Date;
  turno: {
    id: string;
    fecha: string;
    horaInicio: string;
    cliente: string;
    servicio: string;
    profesional: string;
  };
}

export interface PanelNotificaciones {
  noLeidas: number;
  notificaciones: NotificacionVista[];
}

const MAXIMO = 50;

/** Avisos al negocio (RF-36): por ahora, turnos cancelados por el cliente. */
@Injectable()
export class NotificacionService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(
    negocio: Negocio,
    soloDe?: string,
  ): Promise<PanelNotificaciones> {
    const propias = { negocioId: negocio.id, turno: enLaAgendaDe(soloDe) };
    const repositorio = this.dataSource.getRepository(Notificacion);
    const [notificaciones, noLeidas] = await Promise.all([
      repositorio.find({
        where: propias,
        relations: {
          turno: { cliente: true, servicio: true, profesional: true },
        },
        order: { creadaEn: 'DESC' },
        take: MAXIMO,
      }),
      repositorio.countBy({ ...propias, leida: false }),
    ]);
    return {
      noLeidas,
      notificaciones: notificaciones.map((n) => ({
        id: n.id,
        tipo: n.tipo,
        leida: n.leida,
        creadaEn: n.creadaEn,
        turno: {
          id: n.turno.id,
          fecha: n.turno.fecha,
          horaInicio: n.turno.horaInicio.slice(0, 5),
          cliente: n.turno.cliente.nombre,
          servicio: n.turno.servicio.nombre,
          profesional: n.turno.profesional.nombreVisible,
        },
      })),
    };
  }

  async marcarLeidas(negocio: Negocio, soloDe?: string): Promise<void> {
    const repositorio = this.dataSource.getRepository(Notificacion);
    const sinLeer = await repositorio.findBy({
      negocioId: negocio.id,
      leida: false,
      turno: enLaAgendaDe(soloDe),
    });
    if (sinLeer.length > 0) {
      await repositorio.update(
        sinLeer.map(({ id }) => id),
        { leida: true },
      );
    }
  }
}
