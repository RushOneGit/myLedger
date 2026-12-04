import { z } from 'zod/v4';

// One source of truth for "positive amount", shared by the HTTP DTO decorator
// (IsPositiveAmount) and MCP tool schemas, so the two can never drift apart.
export const POSITIVE_AMOUNT = /^(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)$/;
export const AMOUNT_MAX_LENGTH = 40;
export const POSITIVE_AMOUNT_MESSAGE = 'must be a positive decimal string, e.g. "150.50"';

// Zod equivalent of IsPositiveAmount(). Stays a string: money never goes through Number().
export const zPositiveAmount = () =>
  z
    .string()
    .max(AMOUNT_MAX_LENGTH)
    .regex(POSITIVE_AMOUNT, { error: `amount ${POSITIVE_AMOUNT_MESSAGE}` })
    .describe('Positive decimal string, e.g. "150.50"');
