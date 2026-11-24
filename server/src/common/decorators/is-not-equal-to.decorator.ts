// common/decorators/is-not-equal-to.decorator.ts
import { registerDecorator } from 'class-validator';
import type { ValidationArguments, ValidationOptions } from 'class-validator';

/**
 * Fails when the decorated property equals another property of the same object.
 * String comparison is case-insensitive (Postgres `uuid` ignores case, and @IsUUID accepts uppercase).
 * Non-string values pass: type checks are left to other decorators (e.g. @IsUUID).
 */
export function IsNotEqualTo(property: string, validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'isNotEqualTo',
      target: object.constructor,
      propertyName,
      constraints: [property],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          const [relatedName] = args.constraints as [string];
          const related = (args.object as Record<string, unknown>)[relatedName];
          if (typeof value !== 'string' || typeof related !== 'string') return true;
          return value.toLowerCase() !== related.toLowerCase();
        },
        defaultMessage(args: ValidationArguments): string {
          const [relatedName] = args.constraints as [string];
          return `${args.property} must be different from ${relatedName}`;
        },
      },
    });
  };
}
