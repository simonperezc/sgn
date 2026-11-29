import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

/** A quién se le presenta la cláusula: usuarios del sistema o clientes de un negocio. */
export enum DestinatarioPolitica {
  USUARIO = 'USUARIO',
  /** Clientes/pacientes que reservan por el formulario web (CU 7, RF-30). */
  CLIENTE = 'CLIENTE',
}

/**
 * Versión de la política de privacidad / cláusula de consentimiento (RNF-15).
 * Cada destinatario tiene sus propias versiones.
 */
@Entity('politica_privacidad')
@Unique('uq_politica_destinatario_version', ['destinatario', 'version'])
export class PoliticaPrivacidad {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: DestinatarioPolitica,
    enumName: 'destinatario_politica',
    default: DestinatarioPolitica.USUARIO,
  })
  destinatario: DestinatarioPolitica;

  @Column()
  version: string;

  /** En la de clientes, "{negocio}" se reemplaza por el nombre del negocio al mostrarla. */
  @Column({ type: 'text' })
  texto: string;

  @Column({ name: 'vigente_desde', type: 'timestamptz' })
  vigenteDesde: Date;
}
