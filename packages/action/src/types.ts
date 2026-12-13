import { Diagnostic, FindingSeverity, FINDING_SEVERITIES } from '@rehan-shashi/timebomb-schema';

export interface ActionInputs {
  repoPath: string;
  baseReportPath?: string;
  now?: string;
  failOn?: FindingSeverity;
  sarifFile?: string;
  postComment?: boolean;
  githubToken?: string;
  prNumber?: number;
  repoOwner?: string;
  repoName?: string;
  isDraftPr?: boolean;
  isShallowClone?: boolean;
}

export interface ActionOutputs {
  findingsCount: number;
  hardReach: number;
  sarifFile: string;
  commentPosted: boolean;
  exitCode: number;
  diagnostics?: Diagnostic[];
  stepSummary?: string;
}

export interface GitHubClient {
  findComment(
    owner: string,
    repo: string,
    prNumber: number,
    signature: string,
  ): Promise<{ id: number; body: string } | null>;
  createComment(owner: string, repo: string, prNumber: number, body: string): Promise<void>;
  updateComment(owner: string, repo: string, commentId: number, body: string): Promise<void>;
}

export function validateActionInputs(inputs: ActionInputs): void {
  if (!inputs.repoPath || typeof inputs.repoPath !== 'string') {
    throw new Error('TBE-2101: action input repoPath must be a non-empty string');
  }
  if (
    inputs.failOn !== undefined &&
    inputs.failOn !== ('none' as unknown) &&
    !(FINDING_SEVERITIES as readonly string[]).includes(inputs.failOn)
  ) {
    throw new Error(`TBE-2102: invalid fail-on severity '${String(inputs.failOn)}'`);
  }
  if (inputs.sarifFile && inputs.sarifFile.includes('\0')) {
    throw new Error('TBE-2103: invalid NUL byte in sarifFile input');
  }
}
