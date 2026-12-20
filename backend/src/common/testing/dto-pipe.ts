import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';

// Same options as main.ts, so a DTO is checked here exactly as it is in the running API.
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

export function validateBody<T>(
  dto: new () => T,
  value: unknown,
): Promise<T> {
  return pipe.transform(value, {
    type: 'body',
    metatype: dto,
  } as ArgumentMetadata) as Promise<T>;
}

export function validateQuery<T>(
  dto: new () => T,
  value: unknown,
): Promise<T> {
  return pipe.transform(value, {
    type: 'query',
    metatype: dto,
  } as ArgumentMetadata) as Promise<T>;
}
