import { isISO8601 } from 'class-validator';
import { z } from 'zod/v4';

// One source of truth for "ISO-8601 moment with an offset" (ADR-0010), shared by
// the HTTP DTO decorator (IsIsoMoment) and MCP tool schemas.
export const ISO_8601_OPTIONS = { strict: true, strictSeparator: true } as const;
// The value must end with Z or ±hh:mm
export const OFFSET_AT_END = /(?:Z|[+-]\d{2}:\d{2})$/;
export const ISO_MOMENT_MESSAGE = 'must be an ISO-8601 moment with an offset (Z or ±hh:mm)';

// Zod equivalent of IsIsoMoment(). Reuses class-validator's isISO8601 so both
// entrypoints accept exactly the same strings.
export const zIsoMoment = (field: string) =>
  z
    .string()
    .regex(OFFSET_AT_END, { error: `${field} ${ISO_MOMENT_MESSAGE}` })
    .refine((value) => isISO8601(value, ISO_8601_OPTIONS), {
      error: `${field} ${ISO_MOMENT_MESSAGE}`,
    })
    .describe('ISO-8601 moment with an offset, e.g. "2026-11-01T00:00:00+02:00"');
