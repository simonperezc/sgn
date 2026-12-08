import { Module } from '@nestjs/common';
import { NegociosModule } from '../negocios/negocios.module';
import { EmpleadoController } from './empleado.controller';
import { EmpleadoService } from './empleado.service';

/** Empleados del negocio y permisos por panel (CU 13). */
@Module({
  imports: [NegociosModule],
  controllers: [EmpleadoController],
  providers: [EmpleadoService],
})
export class EmpleadosModule {}
