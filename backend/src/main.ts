import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { RequestMethod, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { AppModule } from './app.module.js';
import { configureApplication } from './app.setup.js';

function configureFrontendStatic(app: INestApplication, distPath: string) {
  const resolvedDist = resolve(distPath);
  const indexHtml = join(resolvedDist, 'index.html');
  if (!existsSync(indexHtml)) {
    throw new Error(
      `FRONTEND_DIST_PATH tidak memuat index.html: ${resolvedDist}`,
    );
  }

  app.use(express.static(resolvedDist, { index: false, dotfiles: 'ignore' }));
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return next();
    }
    const pathname = request.path;
    if (
      pathname === '/health' ||
      pathname === '/api' ||
      pathname.startsWith('/api/')
    ) {
      return next();
    }
    if (extname(pathname)) {
      return next();
    }
    return response.sendFile(indexHtml);
  });
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  configureApplication(app);

  const frontendDistPath = config.get<string>('FRONTEND_DIST_PATH');
  if (frontendDistPath) {
    configureFrontendStatic(app, frontendDistPath);
  }

  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.enableShutdownHooks();

  await app.listen(
    config.getOrThrow<number>('PORT'),
    config.getOrThrow<string>('HOST'),
  );
}

await bootstrap();
