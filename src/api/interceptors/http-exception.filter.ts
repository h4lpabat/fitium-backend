import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  ApplicationError,
  ApplicationErrorKind,
} from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { ApiResponse } from 'src/application/shared/response';
import { DomainError } from 'src/domain/errors/domain.error';
import { RepositoryError } from 'src/domain/errors/repository.error';

const KIND_TO_HTTP: Record<ApplicationErrorKind, HttpStatus> = {
  VALIDATION: HttpStatus.BAD_REQUEST,
  UNAUTHORIZED: HttpStatus.UNAUTHORIZED,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  CONFLICT: HttpStatus.CONFLICT,
  INFRASTRUCTURE: HttpStatus.SERVICE_UNAVAILABLE,
  INTERNAL: HttpStatus.INTERNAL_SERVER_ERROR,
};

const INTERNAL_MESSAGE = 'Error interno del servidor';

interface ResolvedError {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}

/**
 * Filtro global (registrado por DI con APP_FILTER en AppModule). Traduce
 * cualquier excepción al contrato `ApiResponse` y registra los 5xx como
 * `http.server_error` con el error original (código, stack y causa). Los
 * 4xx no se registran aquí: ya los cubre el log de acceso
 * (`http.request.completed`, nivel warn).
 *
 * Es la ÚNICA línea de nivel error de un 5xx (alertas: contar
 * `http.server_error`): el log de acceso de un 5xx va en warn y los eventos
 * `*.failed` de los casos de uso van en warn sin el error (su stack está aquí,
 * con el mismo requestId).
 */
@Injectable()
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const resolved = this.resolve(exception);

    if (resolved.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        'http.server_error',
        {
          method: request.method,
          path: pathWithoutQuery(request.originalUrl ?? request.url),
          statusCode: resolved.statusCode,
          code: resolved.code,
        },
        exception,
      );
    }

    const body: ApiResponse = {
      success: false,
      statusCode: resolved.statusCode,
      code: resolved.code,
      message: resolved.message,
      details: resolved.details,
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    response.status(resolved.statusCode).json(body);
  }

  private resolve(exception: unknown): ResolvedError {
    // Errores de aplicación: camino esperado.
    if (exception instanceof ApplicationError) {
      return this.fromApplicationError(exception);
    }

    // Defensa: si una capa deja escapar su error, igual se traduce bien.
    if (exception instanceof DomainError) {
      return this.fromApplicationError(fromDomainError(exception));
    }

    if (exception instanceof RepositoryError) {
      return this.fromApplicationError(fromRepositoryError(exception));
    }

    // Errores propios de Nest (ValidationPipe, ZodValidationPipe, guards, etc.).
    if (exception instanceof HttpException) {
      return this.fromHttpException(exception);
    }

    // Bugs no controlados: nunca exponer el mensaje interno (se registra
    // completo en el log).
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: INTERNAL_MESSAGE,
    };
  }

  private fromApplicationError(error: ApplicationError): ResolvedError {
    const isInternal = error.kind === 'INTERNAL';

    return {
      statusCode: KIND_TO_HTTP[error.kind],
      code: error.code,
      message: isInternal ? INTERNAL_MESSAGE : error.message,
      details: isInternal ? undefined : error.details,
    };
  }

  private fromHttpException(exception: HttpException): ResolvedError {
    const statusCode = exception.getStatus();
    const exceptionResponse = exception.getResponse();

    let message = exception.message;
    let code = HttpStatus[statusCode] ?? 'HTTP_ERROR';
    let details: unknown;

    if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
    } else if (exceptionResponse && typeof exceptionResponse === 'object') {
      const payload = exceptionResponse as Record<string, unknown>;

      if (Array.isArray(payload.message)) {
        message = payload.message.join(', ');
        details = payload.message;
      } else if (typeof payload.message === 'string') {
        message = payload.message;
      }

      if (typeof payload.code === 'string') {
        code = payload.code;
      }

      if (payload.details !== undefined) {
        details = payload.details;
      }

      if (payload.errors !== undefined) {
        details = payload.errors;

        // ZodValidationException devuelve { message: 'Validation failed', errors: issues }.
        // Usamos los mensajes de los issues para que el 400 sea útil.
        if (Array.isArray(payload.errors)) {
          const issueMessages = payload.errors
            .map((issue) =>
              issue &&
              typeof issue === 'object' &&
              typeof (issue as Record<string, unknown>).message === 'string'
                ? ((issue as Record<string, unknown>).message as string)
                : null,
            )
            .filter(
              (issueMessage): issueMessage is string => issueMessage !== null,
            );

          if (issueMessages.length > 0) {
            message = issueMessages.join(', ');
          }
        }
      }
    }

    return {
      statusCode,
      code,
      message,
      details,
    };
  }
}

function pathWithoutQuery(url: string | undefined): string {
  return (url ?? '').split('?')[0];
}
