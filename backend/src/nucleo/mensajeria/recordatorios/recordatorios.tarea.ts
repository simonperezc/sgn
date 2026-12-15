import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { CANAL_MENSAJERIA, type CanalMensajeria } from '../canal-mensajeria';
import { RecordatoriosService } from './recordatorios.service';

const CADA_MS = 60_000;

/**
 * Tarea programada de los recordatorios: corre cada minuto dentro del
 * backend, así cumple la ventana de ±5 minutos (RNF-24) mientras el servidor
 * esté encendido. Sin Telegram configurado no arranca.
 */
@Injectable()
export class RecordatoriosTarea
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(RecordatoriosTarea.name);
  private temporizador?: NodeJS.Timeout;
  private enCurso = false;

  constructor(
    private readonly recordatorios: RecordatoriosService,
    @Inject(CANAL_MENSAJERIA) private readonly canal: CanalMensajeria,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.canal.configurado()) {
      return;
    }
    this.temporizador = setInterval(() => void this.correr(), CADA_MS);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.temporizador);
  }

  /** Una ejecución por vez: si la anterior sigue, esta se saltea. */
  private async correr(): Promise<void> {
    if (this.enCurso) {
      return;
    }
    this.enCurso = true;
    try {
      const { enviados, fallidos } = await this.recordatorios.ejecutar();
      if (enviados + fallidos > 0) {
        this.logger.log(
          `Recordatorios: ${enviados} enviados, ${fallidos} con error`,
        );
      }
    } catch (error) {
      this.logger.error(`Falló la tarea de recordatorios: ${String(error)}`);
    } finally {
      this.enCurso = false;
    }
  }
}
