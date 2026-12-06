import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  compactCodeWithoutComments,
  readModuleMetadata,
} from './app-source.testspec';

const APP_MODULE = join(__dirname, 'app.module.ts');
const MAIN = join(__dirname, 'main.ts');

describe('Cableado de AppModule y main.ts (logging)', () => {
  it('AppModule importa LoggingModule', () => {
    expect(readModuleMetadata(APP_MODULE).imports).toContain('LoggingModule');
  });

  it('AppModule registra AllExceptionsFilter por DI (APP_FILTER)', () => {
    expect(readModuleMetadata(APP_MODULE).providers).toContain(
      '{provide:APP_FILTER,useClass:AllExceptionsFilter}',
    );
  });

  it('main.ts ya no crea el filtro a mano', () => {
    const code = compactCodeWithoutComments(MAIN);
    expect(code).not.toContain('newAllExceptionsFilter(');
    expect(code).not.toContain('useGlobalFilters(');
  });

  it('main.ts arranca con la misma configuración que prueba app.setup.spec (APP_CREATE_OPTIONS + configureApp)', () => {
    const code = compactCodeWithoutComments(MAIN);
    expect(code).toContain(
      'NestFactory.create<NestExpressApplication>(AppModule,APP_CREATE_OPTIONS)',
    );
    expect(code).toContain('configureApp(app)');
  });

  it('main.ts registra en JSON un fallo de arranque y sale con código 1', () => {
    const code = compactCodeWithoutComments(MAIN);
    expect(code).toContain('bootstrap().catch(');
    expect(code).toContain('reportBootstrapFailure(');
    expect(code).toContain('process.exit(1)');
  });

  it('configureApp usa el adaptador JSON para los logs de Nest', () => {
    const code = compactCodeWithoutComments(join(__dirname, 'app.setup.ts'));
    expect(code).toContain('app.useLogger(app.get(NestLoggerAdapter))');
  });

  it('readModuleMetadata ignora elementos comentados', () => {
    const dir = mkdtempSync(join(tmpdir(), 'module-src-'));
    const file = join(dir, 'fake.module.ts');
    writeFileSync(
      file,
      [
        "import { Module } from '@nestjs/common';",
        '@Module({',
        '  imports: [',
        '    // ScheduleModule.forRoot(),',
        '    /* LoggingModule, */',
        '    PrismaModule,',
        '  ],',
        '  providers: [',
        '    // { provide: APP_FILTER, useClass: AllExceptionsFilter },',
        '  ],',
        '})',
        'export class FakeModule {}',
      ].join('\n'),
    );
    try {
      expect(readModuleMetadata(file)).toEqual({
        imports: ['PrismaModule'],
        providers: [],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
