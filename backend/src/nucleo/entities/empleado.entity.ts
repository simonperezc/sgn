import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Negocio } from './negocio.entity';
import { Usuario } from './usuario.entity';

/**
 * Vínculo de un usuario registrado como empleado de un negocio (CU 13, RF-52).
 * La baja borra el vínculo (RF-53): los turnos y clientes no dependen de él.
 */
@Entity('empleado')
@Unique('uq_empleado_negocio_usuario', ['negocioId', 'usuarioId'])
export class Empleado {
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

  /**
   * Paneles individuales (RF-55). Nulo: usa los paneles por defecto del
   * negocio (RF-54), así un cambio en los de por defecto le llega.
   */
  @Column({ type: 'text', array: true, nullable: true })
  paneles: string[] | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
