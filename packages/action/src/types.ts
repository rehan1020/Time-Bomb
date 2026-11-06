import { FindingSeverity } from '@timebomb/schema';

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
}

export interface ActionOutputs {
  findingsCount: number;
  hardReach: number;
  sarifFile: string;
  commentPosted: boolean;
  exitCode: number;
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
