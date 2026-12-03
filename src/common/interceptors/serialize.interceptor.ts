import {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
  UseInterceptors,
  InternalServerErrorException,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { plainToInstance } from 'class-transformer';
import { ClassType } from '@/common/interfaces/class-type.interface';

export function Serialize(dto: ClassType) {
  if (typeof dto !== 'function') {
    throw new InternalServerErrorException(
      'Serialize() expects a class constructor, not a primitive type.',
    );
  }
  return UseInterceptors(new SerializeInterceptor(dto));
}

export class SerializeInterceptor implements NestInterceptor {
  constructor(private readonly dto: ClassType) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    // Code to run before the request is handled by the controller
    return next.handle().pipe(
      map((data: unknown) => {
        // Code to run after the controller has returned a response
        if (data === null || data === undefined) {
          return null;
        }

        // Check if response is a paginated result from nestjs-paginate
        // Paginated responses have: { data: [...], meta: {...}, links: {...} }
        if (this.isPaginatedResponse(data)) {
          const paginated = data as {
            data: unknown[];
            [key: string]: unknown;
          };
          return {
            ...paginated, // Preserve meta, links, and other properties
            data: plainToInstance(this.dto, paginated.data, {
              excludeExtraneousValues: true,
            }) as unknown[],
          };
        }

        // Check if response is an array (for non-paginated list endpoints)
        if (Array.isArray(data)) {
          return plainToInstance(this.dto, data, {
            excludeExtraneousValues: true,
          }) as unknown[];
        }

        // For single entity responses
        return plainToInstance(this.dto, data, {
          excludeExtraneousValues: true,
        }) as Record<string, unknown>;
      }),
    );
  }

  // Helper method to detect nestjs-paginate response structure
  //  Checks for presence of 'data', 'meta', and 'links' properties
  private isPaginatedResponse(data: unknown): boolean {
    return (
      typeof data === 'object' &&
      data !== null &&
      'data' in data &&
      'meta' in data &&
      'links' in data &&
      Array.isArray((data as { data: unknown }).data)
    );
  }
}
