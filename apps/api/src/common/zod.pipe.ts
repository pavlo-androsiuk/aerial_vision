import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { zodFieldErrors } from '@vox/shared';
import { Errors } from './errors';

/** Validates and normalises a request body/query with a shared zod schema. */
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value ?? {});
    if (!r.success) throw Errors.validation(zodFieldErrors(r.error));
    return r.data;
  }
}

export const zBody = <T extends z.ZodType>(schema: T) => new ZodPipe(schema);
