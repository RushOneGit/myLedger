import { applyDecorators } from '@nestjs/common';
import { IsISO8601, Matches } from 'class-validator';
import { ISO_8601_OPTIONS, ISO_MOMENT_MESSAGE, OFFSET_AT_END } from '../validation/iso-moment';

export function IsIsoMoment(): PropertyDecorator {
  return applyDecorators(
    IsISO8601(ISO_8601_OPTIONS),
    Matches(OFFSET_AT_END, {
      message: `$property ${ISO_MOMENT_MESSAGE}`,
    }),
  );
}
