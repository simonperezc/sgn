import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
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

  async listar(negocio: Negocio): Promise<PanelNotificaciones> {
    const repositorio = this.dataSource.getRepository(Notificacion);
    const [notificaciones, noLeidas] = await Promise.all([
      repositorio.find({
        where: { negocioId: negocio.id },
        relations: { turno: { cliente: true, servicio: true } },
        order: { creadaEn: 'DESC' },
        take: MAXIMO,
      }),
      repositorio.countBy({ negocioId: negocio.id, leida: false }),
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
        },
      })),
    };
  }

  async marcarLeidas(negocio: Negocio): Promise<void> {
    await this.dataSource
      .getRepository(Notificacion)
      .update({ negocioId: negocio.id, leida: false }, { leida: true });
  }
}
