import type { EntityManager } from 'typeorm';
import { Profesional } from '../entities/profesional.entity';
import type { Usuario } from '../entities/usuario.entity';
import { nombreVisibleInicial } from './profesional.validacion';

/**
 * El dueño y cada empleado nuevo quedan marcados como "atiende turnos"
 * (RF-101). Si la persona ya había trabajado en el negocio, se reactiva su
 * registro con el nombre visible y los servicios que tenía.
 */
export async function marcarComoProfesional(
  em: EntityManager,
  negocioId: string,
  usuario: Pick<Usuario, 'id' | 'nombre'>,
): Promise<void> {
  await em
    .createQueryBuilder()
    .insert()
    .into(Profesional)
    .values({
      negocioId,
      usuarioId: usuario.id,
      nombreVisible: nombreVisibleInicial(usuario.nombre),
      atiende: true,
    })
    .orUpdate(['atiende'], ['negocio_id', 'usuario_id'])
    .execute();
}
