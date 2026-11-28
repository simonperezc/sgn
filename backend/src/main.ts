import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  });
  // En Azure App Service la petición llega por un proxy: la IP real del cliente
  // es la que agrega ese proxy en X-Forwarded-For (límite de pedidos, RNF-11).
  // Se confía en un solo salto para que el cliente no pueda falsearla.
  if (process.env.WEBSITE_SITE_NAME) {
    app.set('trust proxy', 1);
  }
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
