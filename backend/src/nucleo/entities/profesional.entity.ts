import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type { HorarioDisponible } from '../negocios/negocio.validacion';
import { Negocio } from './negocio.entity';
import { Servicio } from './servicio.entity';
import { Usuario } from './usuario.entity';

/**
 * Integrante del negocio (dueño o empleado) que puede atender turnos (CU 24,
 * RF-101). Es independiente del vínculo de empleado: la baja borra ese vínculo
 * y acá solo deja de atender, para conservar quién atendió cada turno.
 */
@Entity('profesional')
@Unique('uq_profesional_negocio_usuario', ['negocioId', 'usuarioId'])
export class Profesional {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'negocio_id', type: 'uuid' })
  negocioId: string;

  @ManyToOne(() => Negocio, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @ManyToOne(() => Usuario, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'usuario_id' })
  usuario: Usuario;

  /** Lo único que ven los clientes: nunca el correo ni la cuenta (RNF-33). */
  @Column({ name: 'nombre_visible', type: 'varchar', length: 100 })
  nombreVisible: string;

  @Column()
  atiende: boolean;

  /** Realiza todos los servicios, incluidos los que se creen después. */
  @Column({ name: 'todos_los_servicios', default: true })
  todosLosServicios: boolean;

  /** Los que realiza cuando `todosLosServicios` es falso. */
  @ManyToMany(() => Servicio)
  @JoinTable({
    name: 'profesional_servicio',
    joinColumn: { name: 'profesional_id' },
    inverseJoinColumn: { name: 'servicio_id' },
  })
  servicios: Servicio[];

  /** Horario propio (RF-103); nulo: sigue el del servicio o el del negocio. */
  @Column({ type: 'jsonb', nullable: true })
  horario: HorarioDisponible | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
