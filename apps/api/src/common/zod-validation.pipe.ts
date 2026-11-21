import { BadRequestException, PipeTransform } from '@nestjs/common';

/** Kiểu tối thiểu của một zod schema – không cần import zod trực tiếp */
interface SafeParseSchema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };
}

/** Validate body bằng zod schema dùng chung trong @gg-meet/shared */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: SafeParseSchema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException(result.error.issues.map((i) => i.message));
    }
    return result.data;
  }
}
