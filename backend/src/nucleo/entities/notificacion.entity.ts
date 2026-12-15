import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { TipoNotificacion } from './enums';
import { Negocio } from './negocio.entity';
import { Turno } from './turno.entity';

/** Aviso al negocio, por ejemplo un turno cancelado por el cliente (RF-36). */
@Entity('notificacion')
@Unique('uq_notificacion_turno_tipo', ['turnoId', 'tipo'])
export class Notificacion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'negocio_id', type: 'uuid' })
  negocioId: string;

  @ManyToOne(() => Negocio, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio;

  @Column({ name: 'turno_id', type: 'uuid' })
  turnoId: string;

  @ManyToOne(() => Turno, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'turno_id' })
  turno: Turno;

  @Column({
    type: 'enum',
    enum: TipoNotificacion,
    enumName: 'tipo_notificacion',
  })
  tipo: TipoNotificacion;

  @Column({ default: false })
  leida: boolean;

  @CreateDateColumn({ name: 'creada_en', type: 'timestamptz' })
  creadaEn: Date;
}
