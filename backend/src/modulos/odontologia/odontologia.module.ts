import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NegociosModule } from '../../nucleo/negocios/negocios.module';
import { AntecedenteService } from './antecedentes/antecedente.service';
import { AntecedenteClinico } from './entities/antecedente-clinico.entity';
import { OdontologiaController } from './odontologia.controller';

@Module({
  imports: [NegociosModule, TypeOrmModule.forFeature([AntecedenteClinico])],
  controllers: [OdontologiaController],
  providers: [AntecedenteService],
})
export class OdontologiaModule {}
