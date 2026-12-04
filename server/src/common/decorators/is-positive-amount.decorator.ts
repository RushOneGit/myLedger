// common/decorators/is-positive-amount.decorator.ts
import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength } from 'class-validator';
import {
  AMOUNT_MAX_LENGTH,
  POSITIVE_AMOUNT,
  POSITIVE_AMOUNT_MESSAGE,
} from '../validation/positive-amount';

export function IsPositiveAmount(): PropertyDecorator {
  return applyDecorators(
    IsString(),
    MaxLength(AMOUNT_MAX_LENGTH),
    Matches(POSITIVE_AMOUNT, {
      message: `$property ${POSITIVE_AMOUNT_MESSAGE}`,
    }),
  );
}
