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

  it('main.ts usa el adaptador JSON para los logs de Nest (con buffer de arranque)', () => {
    const code = compactCodeWithoutComments(MAIN);
    expect(code).toContain('NestFactory.create(AppModule,{bufferLogs:true})');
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
