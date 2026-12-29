import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { EstadoPresupuesto } from './enums';
import { PagoPresupuesto } from './pago-presupuesto.entity';
import { Tratamiento } from './tratamiento.entity';

/** Presupuesto de un tratamiento (CU 15, RF-61): uno solo por tratamiento. */
@Entity('presupuesto')
@Check('chk_presupuesto_monto', `"monto_total" > 0`)
export class Presupuesto {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** La relación uno a uno crea la restricción única (CP-S6-30). */
  @Column({ name: 'tratamiento_id', type: 'uuid' })
  tratamientoId: string;

  @OneToOne(() => Tratamiento, (tratamiento) => tratamiento.presupuesto, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'tratamiento_id' })
  tratamiento: Tratamiento;

  /** TypeORM lo devuelve como string. */
  @Column({ name: 'monto_total', type: 'numeric', precision: 12, scale: 2 })
  montoTotal: string;

  @Column({
    type: 'enum',
    enum: EstadoPresupuesto,
    enumName: 'estado_presupuesto',
    default: EstadoPresupuesto.PENDIENTE,
  })
  estado: EstadoPresupuesto;

  /** Día en que se presentó; se renueva si se vuelve a presentar. */
  @Column({ type: 'date' })
  fecha: string;

  @OneToMany(() => PagoPresupuesto, (pago) => pago.presupuesto)
  pagos: PagoPresupuesto[];

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
