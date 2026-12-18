import { describe, expect, it } from "vitest"
import {
  check,
  commentKind,
  MARK,
  parseAllowlist,
  PHRASE,
  pullRequestsForRun,
  resolve,
} from "../.github/scripts/cla.mjs"

// The CLA check of .github/workflows/cla.yml against a stand-in for the
// GitHub API. Invented accounts throughout.

const OWNER = { owner: "acme", repo: "dues" }
const MAINTAINER = { id: 1, login: "acme" }
const ALICE = { id: 11, login: "alice-dev" }
const BOB = { id: 12, login: "bob-builds" }
const FORK = { id: 900, owner: { login: "alice-dev" } }
const HOME = { id: 100, owner: { login: "acme" } }

type Pr = {
  number: number
  state: string
  user: { id: number; login: string }
  head: { sha: string; ref: string; repo: { id: number } | null }
}

function pr(
  number: number,
  sha: string,
  user = ALICE,
  repo: { id: number } | null = FORK,
  ref = "fix-typo"
): Pr {
  return { number, state: "open", user, head: { sha, ref, repo } }
}

/** A stand-in for the slice of Octokit the check uses, recording writes. */
function fakeGitHub({
  prs = [] as Pr[],
  commits = {} as Record<number, { sha: string; author: unknown }[]>,
  comments = {} as Record<
    number,
    { id: number; body: string; user: unknown }[]
  >,
  files = [{ signed: [] as { id: number }[] }] as {
    signed: { id: number }[]
  }[],
} = {}) {
  let reads = 0
  const writes = {
    statuses: [] as { sha: string; state: string; description: string }[],
    created: [] as { issue_number: number; body: string }[],
    updated: [] as { comment_id: number; body: string }[],
    signatures: [] as { signed: { id: number; login: string }[] }[],
    listed: [] as string[],
  }
  const github = {
    paginate: async (
      fn: (p: Record<string, unknown>) => Promise<{ data: unknown[] }>,
      params: Record<string, unknown>
    ) => (await fn(params)).data,
    rest: {
      pulls: {
        get: async ({ pull_number }: { pull_number: number }) => {
          const found = prs.find((p) => p.number === pull_number)
          if (!found)
            throw Object.assign(new Error("Not Found"), { status: 404 })
          return { data: found }
        },
        // Matched on the branch name alone, looser than GitHub, so the
        // check's own filter on the head repository is what is tested.
        list: async ({ head }: { head: string }) => {
          writes.listed.push(head)
          const ref = head.split(":")[1]
          return {
            data: prs.filter((p) => p.state === "open" && p.head.ref === ref),
          }
        },
        listCommits: async ({ pull_number }: { pull_number: number }) => ({
          data: commits[pull_number] ?? [],
        }),
      },
      repos: {
        getContent: async () => {
          const file = files[Math.min(reads++, files.length - 1)]!
          return {
            data: {
              sha: `file-${reads}`,
              content: Buffer.from(JSON.stringify(file)).toString("base64"),
            },
          }
        },
        createOrUpdateFileContents: async ({
          content,
        }: {
          content: string
        }) => {
          const next = JSON.parse(Buffer.from(content, "base64").toString())
          writes.signatures.push(next)
          files.push(next)
          reads = files.length - 1
          return { data: {} }
        },
        createCommitStatus: async (s: {
          sha: string
          state: string
          description: string
        }) => {
          writes.statuses.push({
            sha: s.sha,
            state: s.state,
            description: s.description,
          })
          return { data: {} }
        },
      },
      issues: {
        listComments: async ({ issue_number }: { issue_number: number }) => ({
          data: comments[issue_number] ?? [],
        }),
        createComment: async (c: { issue_number: number; body: string }) => {
          writes.created.push({ issue_number: c.issue_number, body: c.body })
          return { data: {} }
        },
        updateComment: async (c: { comment_id: number; body: string }) => {
          writes.updated.push({ comment_id: c.comment_id, body: c.body })
          return { data: {} }
        },
      },
    },
  }
  return { github, writes }
}

const context = (payload: object = {}) => ({
  repo: OWNER,
  payload: { repository: { default_branch: "main" }, ...payload },
})
const ALLOW = "acme,dependabot[bot],github-actions[bot]"

describe("which comments count", () => {
  it("takes the phrase and recheck only as the whole comment", () => {
    expect(commentKind(PHRASE)).toBe("sign")
    expect(commentKind(`  ${PHRASE}\n`)).toBe("sign")
    expect(commentKind("recheck")).toBe("recheck")
    expect(commentKind("Recheck")).toBe("recheck")
    expect(commentKind("please recheck this")).toBeNull()
    expect(commentKind(`${PHRASE}, I think`)).toBeNull()
    expect(commentKind(undefined)).toBeNull()
  })

  it("reads the allowlist without case or blanks", () => {
    expect([...parseAllowlist(" Acme, ,dependabot[bot]")]).toEqual([
      "acme",
      "dependabot[bot]",
    ])
  })
})

describe("which pull requests a CLA request ran for", () => {
  it("finds a pull request of this repository from the run's list", async () => {
    const { github, writes } = fakeGitHub({ prs: [pr(5, "aaa", ALICE, HOME)] })
    const run = {
      head_sha: "aaa",
      head_branch: "fix-typo",
      head_repository: HOME,
      pull_requests: [{ number: 5 }],
    }
    expect(
      (await pullRequestsForRun(github, OWNER, run)).map((p) => p.number)
    ).toEqual([5])
    expect(writes.listed).toEqual([])
  })

  it("finds a fork's pull request by its branch and repository", async () => {
    const { github, writes } = fakeGitHub({
      prs: [pr(7, "bbb"), pr(8, "bbb", ALICE, HOME)],
    })
    const run = {
      head_sha: "bbb",
      head_branch: "fix-typo",
      head_repository: FORK,
      pull_requests: [],
    }
    expect(
      (await pullRequestsForRun(github, OWNER, run)).map((p) => p.number)
    ).toEqual([7])
    expect(writes.listed).toEqual(["alice-dev:fix-typo"])
  })

  it("returns every open pull request of one branch at that commit", async () => {
    const into = (n: number) => pr(n, "ccc")
    const { github } = fakeGitHub({ prs: [into(21), into(20)] })
    const run = {
      head_sha: "ccc",
      head_branch: "fix-typo",
      head_repository: FORK,
    }
    expect(
      (await pullRequestsForRun(github, OWNER, run)).map((p) => p.number)
    ).toEqual([20, 21])
  })

  it("leaves a commit a newer push replaced to that push's run", async () => {
    const { github } = fakeGitHub({
      prs: [pr(9, "new", ALICE, HOME), pr(10, "new")],
    })
    expect(
      await pullRequestsForRun(github, OWNER, {
        head_sha: "old",
        head_branch: "fix-typo",
        head_repository: HOME,
        pull_requests: [{ number: 9 }],
      })
    ).toEqual([])
    expect(
      await pullRequestsForRun(github, OWNER, {
        head_sha: "old",
        head_branch: "fix-typo",
        head_repository: FORK,
      })
    ).toEqual([])
  })

  it("finds nothing for a deleted fork or a run without a branch", async () => {
    const { github, writes } = fakeGitHub({ prs: [pr(11, "ddd")] })
    for (const run of [
      { head_sha: "ddd", head_branch: "fix-typo", head_repository: null },
      {
        head_sha: "ddd",
        head_branch: "fix-typo",
        head_repository: { id: 900 },
      },
      { head_sha: "ddd", head_branch: null, head_repository: FORK },
    ])
      expect(await pullRequestsForRun(github, OWNER, run)).toEqual([])
    expect(writes.listed).toEqual([])
  })

  it("writes the numbers, and the lowest for the concurrency group", async () => {
    const { github } = fakeGitHub({ prs: [pr(31, "eee"), pr(30, "eee")] })
    const outputs: Record<string, string> = {}
    const core = { setOutput: (k: string, v: string) => (outputs[k] = v) }
    await resolve({
      github,
      core,
      context: context({
        workflow_run: {
          head_sha: "eee",
          head_branch: "fix-typo",
          head_repository: FORK,
        },
      }),
    })
    expect(outputs).toEqual({ numbers: "[30,31]", number: "30" })
    await resolve({ github, core, context: context({ issue: { number: 4 } }) })
    expect(outputs).toEqual({ numbers: "[4]", number: "4" })
  })
})

describe("the check", () => {
  it("passes the maintainer's own pull request quietly", async () => {
    const { github, writes } = fakeGitHub({
      prs: [pr(1, "m1", MAINTAINER, HOME)],
      commits: { 1: [{ sha: "m1", author: MAINTAINER }] },
    })
    await check({
      github,
      context: context(),
      numbers: [1],
      allowlist: "ACME",
      canSign: false,
    })
    expect(writes.statuses).toEqual([
      {
        sha: "m1",
        state: "success",
        description: "Everyone has signed the CLA",
      },
    ])
    expect(writes.created).toEqual([])
  })

  it("asks a contributor to sign, and names commits without an account", async () => {
    const { github, writes } = fakeGitHub({
      prs: [pr(2, "c1")],
      commits: {
        2: [
          { sha: "c1aaaaaaa", author: ALICE },
          { sha: "c2bbbbbbb", author: null },
        ],
      },
    })
    await check({
      github,
      context: context(),
      numbers: [2],
      allowlist: ALLOW,
      canSign: false,
    })
    expect(writes.statuses[0]).toMatchObject({ sha: "c1", state: "failure" })
    expect(writes.created).toHaveLength(1)
    expect(writes.created[0]!.body).toContain("Still to sign: @alice-dev")
    expect(writes.created[0]!.body).toContain("Commits c2bbbbb use an email")
  })

  it("records a signature only from the signing job and someone still to sign", async () => {
    const signing = {
      body: PHRASE,
      user: ALICE,
      html_url: "https://example.com/c/1",
      created_at: "2026-12-18T10:00:00Z",
    }
    const setup = () =>
      fakeGitHub({
        prs: [pr(3, "s1")],
        commits: { 3: [{ sha: "s1", author: ALICE }] },
        comments: {
          3: [
            {
              id: 70,
              body: `${MARK}\nasked`,
              user: { login: "github-actions[bot]" },
            },
          ],
        },
      })

    const readOnly = setup()
    await check({
      github: readOnly.github,
      context: context({ issue: { number: 3 }, comment: signing }),
      numbers: [3],
      allowlist: ALLOW,
      canSign: false,
    })
    expect(readOnly.writes.signatures).toEqual([])

    const stranger = setup()
    await check({
      github: stranger.github,
      context: context({
        issue: { number: 3 },
        comment: { ...signing, user: BOB },
      }),
      numbers: [3],
      allowlist: ALLOW,
      canSign: true,
    })
    expect(stranger.writes.signatures).toEqual([])
    expect(stranger.writes.statuses[0]!.state).toBe("failure")

    const signs = setup()
    await check({
      github: signs.github,
      context: context({ issue: { number: 3 }, comment: signing }),
      numbers: [3],
      allowlist: ALLOW,
      canSign: true,
    })
    expect(signs.writes.signatures).toHaveLength(1)
    expect(signs.writes.signatures[0]!.signed).toMatchObject([
      { id: 11, login: "alice-dev", cla: "1.0", pullRequest: 3 },
    ])
    expect(signs.writes.statuses).toEqual([
      {
        sha: "s1",
        state: "success",
        description: "Everyone has signed the CLA",
      },
    ])
    expect(signs.writes.updated).toEqual([
      { comment_id: 70, body: expect.stringContaining("has signed the [CLA]") },
    ])
  })

  it("reads the signatures again before reporting one missing", async () => {
    const { github, writes } = fakeGitHub({
      prs: [pr(4, "r1")],
      commits: { 4: [{ sha: "r1", author: ALICE }] },
      // Another run records Alice between the first read and the status.
      files: [{ signed: [] }, { signed: [{ id: 11 }] }],
    })
    await check({
      github,
      context: context(),
      numbers: [4],
      allowlist: ALLOW,
      canSign: false,
    })
    expect(writes.statuses).toEqual([
      {
        sha: "r1",
        state: "success",
        description: "Everyone has signed the CLA",
      },
    ])
    expect(writes.created).toEqual([])
  })

  it("passes a commit shared by several pull requests only if all pass", async () => {
    const { github, writes } = fakeGitHub({
      prs: [pr(40, "x1"), pr(41, "x1", BOB)],
      commits: {
        40: [{ sha: "x1", author: ALICE }],
        41: [{ sha: "x1", author: ALICE }],
      },
      files: [{ signed: [{ id: 11 }] }],
    })
    const results = await check({
      github,
      context: context(),
      numbers: [40, 41],
      allowlist: ALLOW,
      canSign: false,
    })
    expect(results).toEqual([
      { number: 40, ok: true },
      { number: 41, ok: false },
    ])
    expect(writes.statuses).toEqual([
      {
        sha: "x1",
        state: "failure",
        description: "Waiting for 1 signature(s)",
      },
    ])
    expect(writes.created.map((c) => c.issue_number)).toEqual([41])
  })

  it("leaves a closed pull request alone", async () => {
    const closed = { ...pr(50, "z1"), state: "closed" }
    const { github, writes } = fakeGitHub({ prs: [closed] })
    expect(
      await check({
        github,
        context: context(),
        numbers: [50],
        allowlist: ALLOW,
        canSign: false,
      })
    ).toEqual([])
    expect(writes.statuses).toEqual([])
  })
})
