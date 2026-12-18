// Types for cla.mjs, for the unit tests (tests/cla.test.ts).

type User = { id: number; login: string }
type PullRequest = {
  number: number
  state: string
  user: User
  head: { sha: string; repo?: { id: number } | null }
}
type Commit = { sha: string; author: User | null }
type Signature = {
  login: string
  id: number
  cla: string
  pullRequest: number
  comment: string
  signedAt: string
}
type Comment = {
  id?: number
  body?: string
  user?: User | null
  html_url?: string
  created_at?: string
}
type Run = {
  head_sha?: string
  head_branch?: string | null
  head_repository?: { id?: number; owner?: { login?: string } | null } | null
  pull_requests?: { number: number }[] | null
}
type Verdict = { missing: string[]; unlinked: string[]; ok: boolean }
// The slice of Octokit the check uses; tests pass a fake.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GitHub = any

export const PHRASE: string
export const RECHECK: string
export const VERSION: string
export const BRANCH: string
export const FILE: string
export const MARK: string
export function commentKind(body: unknown): "sign" | "recheck" | null
export function parseAllowlist(text: string | undefined): Set<string>
export function pullRequestsForRun(
  github: GitHub,
  repo: { owner: string; repo: string },
  run: Run | undefined
): Promise<PullRequest[]>
export function resolve(args: {
  github: GitHub
  context: { repo: { owner: string; repo: string }; payload: object }
  core: { setOutput(name: string, value: string): void }
}): Promise<number[]>
export function signersOf(
  pr: PullRequest,
  commits: Commit[],
  allowed: Set<string>
): { signers: Map<number, string>; unlinked: string[] }
export function verdict(
  need: { signers: Map<number, string>; unlinked: string[] },
  signed: { id: number }[]
): Verdict
export function signatureFrom(
  comment: Comment | undefined,
  pr: PullRequest,
  needed: Map<number, string>,
  signed: { id: number }[]
): Signature | null
export function commentBody(
  verdict: Verdict,
  claUrl: string,
  hadComment: boolean
): string | null
export function check(args: {
  github: GitHub
  context: {
    repo: { owner: string; repo: string }
    payload: {
      repository: { default_branch: string }
      issue?: { number: number }
      comment?: Comment
    }
  }
  numbers: number[]
  allowlist: string | undefined
  canSign: boolean
}): Promise<{ number: number; ok: boolean }[]>
