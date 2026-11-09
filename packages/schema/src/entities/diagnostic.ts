import { z } from 'zod';

export interface Diagnostic {
  code: string;
  message: string;
  file?: string;
  line?: number;
  severity?: 'error' | 'warning' | 'info';
}

export const DiagnosticSchema: z.ZodType<Diagnostic> = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  file: z.string().optional(),
  line: z.number().int().positive().optional(),
  severity: z.enum(['error', 'warning', 'info']).optional(),
});
