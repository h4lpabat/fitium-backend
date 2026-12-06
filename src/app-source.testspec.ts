import { readFileSync } from 'fs';
import * as ts from 'typescript';

// Utilidad de tests (excluida del build por el patrón **/*spec.ts).
//
// AppModule no se puede cargar en Jest (@nestjs/config se publica como ESM),
// así que su cableado y el de main.ts se comprueban sobre el código fuente.
// Se analiza con el compilador de TypeScript: los comentarios no son nodos,
// así que un `// ScheduleModule.forRoot(),` comentado NO cuenta.

function parse(path: string): ts.SourceFile {
  return ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.ES2022,
    true,
  );
}

/** Sin espacios ni comas finales (`{a:1,}` → `{a:1}`). */
const compact = (text: string) =>
  text.replace(/\s+/g, '').replace(/,([}\])])/g, '$1');

/** Código sin comentarios y sin espacios (para búsquedas literales). */
export function compactCodeWithoutComments(path: string): string {
  const printer = ts.createPrinter({ removeComments: true });
  return compact(printer.printFile(parse(path)));
}

export interface ModuleMetadataSource {
  imports: string[];
  providers: string[];
}

/**
 * Elementos (texto compacto, sin comentarios) de `imports` y `providers` del
 * primer `@Module({...})` del archivo.
 */
export function readModuleMetadata(path: string): ModuleMetadataSource {
  const sourceFile = parse(path);
  const printer = ts.createPrinter({ removeComments: true });
  const result: ModuleMetadataSource = { imports: [], providers: [] };
  let found = false;

  const visit = (node: ts.Node) => {
    if (
      !found &&
      ts.isDecorator(node) &&
      ts.isCallExpression(node.expression) &&
      node.expression.expression.getText(sourceFile) === 'Module'
    ) {
      found = true;
      const [arg] = node.expression.arguments;
      if (arg && ts.isObjectLiteralExpression(arg)) {
        for (const property of arg.properties) {
          if (
            ts.isPropertyAssignment(property) &&
            ts.isArrayLiteralExpression(property.initializer)
          ) {
            const name = property.name.getText(sourceFile);
            if (name === 'imports' || name === 'providers') {
              result[name] = property.initializer.elements.map((element) =>
                compact(
                  printer.printNode(
                    ts.EmitHint.Expression,
                    element,
                    sourceFile,
                  ),
                ),
              );
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  if (!found) {
    throw new Error(`No se encontró @Module en ${path}`);
  }
  return result;
}
