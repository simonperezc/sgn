import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { EstadoMensajeTurno, TipoMensajeTurno } from './enums';
import { Turno } from './turno.entity';

/**
 * Registro de cada mensaje al cliente sobre un turno. Los recordatorios no
 * se programan: se calculan al ejecutar la tarea, y este registro evita
 * enviarlos dos veces (CP-S5-55). Como la clave incluye el inicio del turno,
 * si el turno se mueve le corresponden recordatorios nuevos (CP-S5-57).
 */
@Entity('mensaje_turno')
@Unique('uq_mensaje_turno', ['turnoId', 'tipo', 'inicioTurno'])
export class MensajeTurno {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'turno_id', type: 'uuid' })
  turnoId: string;

  // Es el registro de mensajes del turno: se va con él.
  @ManyToOne(() => Turno, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'turno_id' })
  turno: Turno;

  @Column({
    type: 'enum',
    enum: TipoMensajeTurno,
    enumName: 'tipo_mensaje_turno',
  })
  tipo: TipoMensajeTurno;

  /** Inicio del turno cuando se envió el mensaje. */
  @Column({ name: 'inicio_turno', type: 'timestamptz' })
  inicioTurno: Date;

  @Column({
    type: 'enum',
    enum: EstadoMensajeTurno,
    enumName: 'estado_mensaje_turno',
  })
  estado: EstadoMensajeTurno;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
