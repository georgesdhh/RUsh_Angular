import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument, observeEnabled } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    observeEnabled() ? { instrument: ObserveInstrument } : {},
  );
  app.disable('x-powered-by');
  configureApp(app);
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
