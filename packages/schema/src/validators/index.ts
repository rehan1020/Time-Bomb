import { ZodError, ZodType } from 'zod';
import { NodeSchema, Node } from '../entities/node.js';
import { EdgeSchema, Edge } from '../entities/edge.js';
import { FindingSchema, Finding } from '../entities/finding.js';
import { ImpactSchema, Impact } from '../entities/impact.js';
import { ReportSchema, Report } from '../entities/report.js';
import { TimebombGraphSchema, TimebombGraph } from '../entities/graph.js';

export interface ValidationErrorDetail {
  path: string;
  message: string;
  code: string;
}

export type ValidationResult<T> =
  | { success: true; data: T; errors?: never }
  | { success: false; errors: ValidationErrorDetail[]; data?: never };

export class SchemaValidationError extends Error {
  public readonly errors: ValidationErrorDetail[];

  constructor(entityName: string, errors: ValidationErrorDetail[]) {
    const formatted = errors.map((e) => `  - [${e.path}]: ${e.message}`).join('\n');
    super(`Schema validation failed for ${entityName}:\n${formatted}`);
    this.name = 'SchemaValidationError';
    this.errors = errors;
  }
}

function formatZodErrors(error: ZodError): ValidationErrorDetail[] {
  return error.errors.map((e) => ({
    path: e.path.join('.') || 'root',
    message: e.message,
    code: e.code,
  }));
}

function runValidation<T>(schema: ZodType<T>, data: unknown): ValidationResult<T> {
  const parsed = schema.safeParse(data);
  if (parsed.success) {
    return { success: true, data: parsed.data };
  }
  return { success: false, errors: formatZodErrors(parsed.error) };
}

function runAssertion<T>(entityName: string, schema: ZodType<T>, data: unknown): T {
  const result = runValidation(schema, data);
  if (!result.success) {
    throw new SchemaValidationError(entityName, result.errors);
  }
  return result.data;
}

export function validateNode(data: unknown): ValidationResult<Node> {
  return runValidation(NodeSchema, data);
}

export function assertValidNode(data: unknown): Node {
  return runAssertion('Node', NodeSchema, data);
}

export function validateEdge(data: unknown): ValidationResult<Edge> {
  return runValidation(EdgeSchema, data);
}

export function assertValidEdge(data: unknown): Edge {
  return runAssertion('Edge', EdgeSchema, data);
}

export function validateFinding(data: unknown): ValidationResult<Finding> {
  return runValidation(FindingSchema, data);
}

export function assertValidFinding(data: unknown): Finding {
  return runAssertion('Finding', FindingSchema, data);
}

export function validateImpact(data: unknown): ValidationResult<Impact> {
  return runValidation(ImpactSchema, data);
}

export function assertValidImpact(data: unknown): Impact {
  return runAssertion('Impact', ImpactSchema, data);
}

export function validateReport(data: unknown): ValidationResult<Report> {
  return runValidation(ReportSchema, data);
}

export function assertValidReport(data: unknown): Report {
  return runAssertion('Report', ReportSchema, data);
}

export function validateGraph(data: unknown): ValidationResult<TimebombGraph> {
  return runValidation(TimebombGraphSchema, data);
}

export function assertValidGraph(data: unknown): TimebombGraph {
  return runAssertion('TimebombGraph', TimebombGraphSchema, data);
}
