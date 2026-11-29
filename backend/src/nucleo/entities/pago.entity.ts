import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { EstadoPago, MetodoPago } from './enums';
import { Turno } from './turno.entity';

/**
 * Pago de un turno (CU 8): uno por turno. Nunca se guardan datos de la tarjeta,
 * solo los identificadores de Mercado Pago y el estado (CP-S4-42).
 */
@Entity('pago')
@Check('chk_pago_monto', `"monto" >= 0`)
export class Pago {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'turno_id', type: 'uuid' })
  turnoId: string;

  /** Uno a uno: la restricción única sobre turno_id la crea la relación. */
  @OneToOne(() => Turno, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'turno_id' })
  turno: Turno;

  /** Precio del servicio al reservar; nulo si el servicio no tiene precio. TypeORM lo devuelve como string. */
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  monto: string | null;

  @Column({ type: 'enum', enum: MetodoPago, enumName: 'metodo_pago' })
  metodo: MetodoPago;

  @Column({ type: 'enum', enum: EstadoPago, enumName: 'estado_pago' })
  estado: EstadoPago;

  @Column({ name: 'id_preferencia_mp', type: 'varchar', nullable: true })
  idPreferenciaMp: string | null;

  /** Único: la misma notificación de Mercado Pago se procesa una sola vez (CP-S4-35). */
  @Column({
    name: 'id_transaccion_mp',
    type: 'varchar',
    nullable: true,
    unique: true,
  })
  idTransaccionMp: string | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;

  @UpdateDateColumn({ name: 'actualizado_en', type: 'timestamptz' })
  actualizadoEn: Date;
}
