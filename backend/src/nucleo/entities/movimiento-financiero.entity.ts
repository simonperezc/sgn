import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { OrigenMovimiento, TipoMovimiento } from './enums';
import { Negocio } from './negocio.entity';
import { Pago } from './pago.entity';

/**
 * Ingreso o gasto del negocio (CU 12, RF-45, RF-46). Los ingresos de pagos
 * aprobados se crean solos (RF-41) y quedan ligados al pago: uno por pago
 * (CP-S4-35). Los manuales se cargan desde el panel de finanzas.
 */
@Entity('movimiento_financiero')
@Check('chk_movimiento_monto', `"monto" > 0`)
@Index('idx_movimiento_negocio_fecha', ['negocioId', 'fecha'])
export class MovimientoFinanciero {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'negocio_id', type: 'uuid' })
  negocioId: string;

  @ManyToOne(() => Negocio, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio;

  @Column({ type: 'enum', enum: TipoMovimiento, enumName: 'tipo_movimiento' })
  tipo: TipoMovimiento;

  /** TypeORM lo devuelve como string. */
  @Column({ type: 'numeric', precision: 12, scale: 2 })
  monto: string;

  @Column({ type: 'varchar', length: 200 })
  concepto: string;

  @Column({ type: 'date' })
  fecha: string;

  @Column({
    type: 'enum',
    enum: OrigenMovimiento,
    enumName: 'origen_movimiento',
    default: OrigenMovimiento.MANUAL,
  })
  origen: OrigenMovimiento;

  /** Pago que originó el ingreso; nulo en los manuales. La relación crea la restricción única. */
  @Column({ name: 'pago_id', type: 'uuid', nullable: true })
  pagoId: string | null;

  @OneToOne(() => Pago, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pago_id' })
  pago: Pago | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
