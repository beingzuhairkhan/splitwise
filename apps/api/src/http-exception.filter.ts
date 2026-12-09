import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ZodError } from 'zod';

@Catch()
export class AppExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(AppExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    let status = 500;
    let message: string | string[] = 'Internal server error';

    if (exception instanceof ZodError) {
      status = 400;
      message = exception.issues.map((issue) => `${issue.path.join('.') || 'request'}: ${issue.message}`);
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      message = typeof body === 'string'
        ? body
        : ((body as { message?: string | string[] }).message || exception.message);
    } else if (exception instanceof Error) {
      this.logger.error(`${exception.name} while handling ${request.method} ${request.path}`);
      if (exception.name === 'CastError' || exception.name === 'ValidationError') {
        status = 400;
        message = 'Request contains invalid data';
      }
    } else {
      this.logger.error(`Unknown exception while handling ${request.method} ${request.path}`);
    }

    response.status(status).json({
      statusCode: status,
      message,
      path: request.path,
    });
  }
}
