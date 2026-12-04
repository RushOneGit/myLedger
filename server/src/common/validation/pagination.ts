import { z } from 'zod/v4';

// One source of truth for page/limit, shared by the HTTP list DTOs and MCP list tools.
export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 100;

// Zod equivalents of the DTOs' @IsInt() @Min(1) [@Max(MAX_LIMIT)] page/limit fields.
export const zPage = (): z.ZodDefault<z.ZodNumber> => z.number().int().min(1).default(DEFAULT_PAGE);
export const zLimit = (): z.ZodDefault<z.ZodNumber> =>
  z.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT);
