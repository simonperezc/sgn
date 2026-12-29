import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Presupuesto } from './presupuesto.entity';

/**
 * Pago parcial de un presupuesto (RF-63). Crea su ingreso en finanzas. No se
 * borra: uno cargado por error se anula, y finanzas registra el gasto.
 */
@Entity('pago_presupuesto')
@Check('chk_pago_presupuesto_monto', `"monto" > 0`)
@Index('idx_pago_presupuesto', ['presupuestoId'])
export class PagoPresupuesto {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'presupuesto_id', type: 'uuid' })
  presupuestoId: string;

  @ManyToOne(() => Presupuesto, (presupuesto) => presupuesto.pagos, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'presupuesto_id' })
  presupuesto: Presupuesto;

  /** TypeORM lo devuelve como string. */
  @Column({ type: 'numeric', precision: 12, scale: 2 })
  monto: string;

  @Column({ type: 'date' })
  fecha: string;

  @Column({ name: 'anulado_en', type: 'timestamptz', nullable: true })
  anuladoEn: Date | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
