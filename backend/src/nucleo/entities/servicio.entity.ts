import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Franja } from '../negocios/negocio.validacion';
import { TipoHorario } from './enums';
import { Negocio } from './negocio.entity';
import { Turno } from './turno.entity';

@Entity('servicio')
export class Servicio {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  nombre: string;

  @Column({ name: 'duracion_min', type: 'int' })
  duracionMin: number;

  /** numeric para no perder centavos; TypeORM lo devuelve como string. */
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  precio: string | null;

  /** Falso cuando se eliminó: deja de ofrecerse, pero el historial lo conserva. */
  @Column({ default: true })
  activo: boolean;

  /** Horario propio del servicio (RF-103). */
  @Column({
    name: 'tipo_horario',
    type: 'enum',
    enum: TipoHorario,
    enumName: 'tipo_horario',
    default: TipoHorario.NEGOCIO,
  })
  tipoHorario: TipoHorario;

  /** Franjas por día de la semana o por fecha "AAAA-MM-DD"; nulo: el del negocio. */
  @Column({ type: 'jsonb', nullable: true })
  horario: Record<string, Franja[]> | null;

  @Column({ name: 'negocio_id', type: 'uuid' })
  negocioId: string;

  @ManyToOne(() => Negocio, (negocio) => negocio.servicios, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio;

  @OneToMany(() => Turno, (turno) => turno.servicio)
  turnos: Turno[];
}
