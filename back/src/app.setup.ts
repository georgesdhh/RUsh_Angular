import { INestApplication, ValidationError, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppException } from './common/errors/app.exception';
import type { EnvironmentVariables } from './config/env.validation';

function flattenErrors(errors: ValidationError[], parent = ''): { field: string; errors: string[] }[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const own = e.constraints ? [{ field, errors: Object.values(e.constraints) }] : [];
    return [...own, ...flattenErrors(e.children ?? [], field)];
  });
}

/** Configuration partagée entre main.ts et les tests e2e. */
export function configureApp(app: INestApplication) {
  const config = app.get(ConfigService<EnvironmentVariables, true>);

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: config
      .get('FRONT_URL', { infer: true })
      .split(',')
      .map((o: string) => o.trim())
      .filter(Boolean),
    credentials: true,
  });
  if (config.get('TRUST_PROXY', { infer: true })) {
    (app as NestExpressApplication).set('trust proxy', 1);
  }
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => new AppException('VALIDATION_ERROR', undefined, flattenErrors(errors)),
    }),
  );

  const doc = new DocumentBuilder()
    .setTitle('RUsh API')
    .setDescription(
      "API RUsh (RSG — Restau, Study & Go!). Authentification : `Authorization: Bearer <access_token Supabase>`. " +
        'Erreurs : `{ statusCode, error, message, details? }` où `error` est un code stable.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));
}
