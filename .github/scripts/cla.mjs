// The CLA check of .github/workflows/cla.yml, run through
// actions/github-script from a checkout of the default branch. It reads
// pull requests, commits and comments through the API, as data, and never
// sees a pull request's code.

export const PHRASE = "I have read the CLA Document and I hereby sign the CLA"
export const RECHECK = "recheck"
export const VERSION = "1.0"
export const BRANCH = "cla-signatures"
export const FILE = "signatures.json"
export const MARK = "<!-- dues-cla -->"
const BOT = "github-actions[bot]"

/** "sign", "recheck" or null for any other comment. */
export function commentKind(body) {
  const text = typeof body === "string" ? body.trim() : ""
  if (text === PHRASE) return "sign"
  if (text.toLowerCase() === RECHECK) return "recheck"
  return null
}

/** Logins that never need to sign, from a comma-separated list. */
export function parseAllowlist(text) {
  return new Set(
    String(text ?? "")
      .split(",")
      .map((login) => login.trim().toLowerCase())
      .filter(Boolean)
  )
}

/**
 * The open pull requests a run of the CLA request was for: those whose
 * head is still the run's commit, from the run's repository. A run lists
 * the pull requests of this repository; one from a fork lists none, so
 * those are looked up by the fork's branch. Several pull requests can
 * share a branch (into different bases). None when a newer push moved the
 * head on (the run for that push answers), or the fork is gone.
 */
export async function pullRequestsForRun(github, { owner, repo }, run) {
  const sha = run?.head_sha
  if (!sha) return []
  const listed = run.pull_requests ?? []
  if (listed.length > 0) {
    const found = []
    for (const { number } of listed) {
      const { data } = await github.rest.pulls.get({
        owner,
        repo,
        pull_number: number,
      })
      found.push(data)
    }
    return byNumber(
      found.filter((pr) => pr.state === "open" && pr.head?.sha === sha)
    )
  }
  const from = run.head_repository?.owner?.login
  const repoId = run.head_repository?.id
  if (!from || repoId == null || !run.head_branch) return []
  const open = await github.paginate(github.rest.pulls.list, {
    owner,
    repo,
    state: "open",
    head: `${from}:${run.head_branch}`,
    per_page: 100,
  })
  return byNumber(
    open.filter((pr) => pr.head?.sha === sha && pr.head?.repo?.id === repoId)
  )
}

const byNumber = (prs) => [...prs].sort((a, b) => a.number - b.number)

/**
 * The pull requests the event is about, by number: the one commented on,
 * or those the CLA request ran for. Written as the job outputs `numbers`
 * (JSON) and `number` (the lowest, for the concurrency group).
 */
export async function resolve({ github, context, core }) {
  const { owner, repo } = context.repo
  const numbers = context.payload.issue
    ? [context.payload.issue.number]
    : (
        await pullRequestsForRun(
          github,
          { owner, repo },
          context.payload.workflow_run
        )
      ).map((pr) => pr.number)
  core.setOutput("numbers", JSON.stringify(numbers))
  core.setOutput("number", numbers.length > 0 ? String(numbers[0]) : "")
  return numbers
}

/**
 * Who must sign a pull request: its opener and every commit author not on
 * the allowlist, by account id. A commit whose email is not on a GitHub
 * account has no author to ask, so it blocks until it is re-authored.
 */
export function signersOf(pr, commits, allowed) {
  const signers = new Map()
  const unlinked = []
  const need = (user) => {
    if (user?.login && !allowed.has(user.login.toLowerCase()))
      signers.set(user.id, user.login)
  }
  need(pr.user)
  for (const commit of commits) {
    if (commit.author) need(commit.author)
    else unlinked.push(commit.sha.slice(0, 7))
  }
  return { signers, unlinked }
}

/** What a pull request still lacks against the signatures on file. */
export function verdict({ signers, unlinked }, signed) {
  const ids = new Set(signed.map((s) => s.id))
  const missing = [...signers]
    .filter(([id]) => !ids.has(id))
    .map(([, login]) => login)
  return {
    missing,
    unlinked,
    ok: missing.length === 0 && unlinked.length === 0,
  }
}

/** The signature a signing comment adds, or null if it adds none. */
export function signatureFrom(comment, pr, needed, signed) {
  if (commentKind(comment?.body) !== "sign") return null
  const id = comment.user?.id
  if (!needed.has(id) || signed.some((s) => s.id === id)) return null
  return {
    login: comment.user.login,
    id,
    cla: VERSION,
    pullRequest: pr.number,
    comment: comment.html_url,
    signedAt: comment.created_at,
  }
}

/** The bot's comment on a pull request, or null when there is nothing to say. */
export function commentBody({ ok, missing, unlinked }, claUrl, hadComment) {
  if (ok)
    return hadComment
      ? `${MARK}\nEveryone in this pull request has signed the [CLA](${claUrl}). Thank you!`
      : null
  const lines = [
    MARK,
    `Thank you for your pull request. Before it can be merged, everyone who wrote a commit in it signs the [Contributor License Agreement](${claUrl}) once. You keep the copyright on your work.`,
  ]
  if (missing.length > 0)
    lines.push(
      "",
      `To sign, post this exact comment: \`${PHRASE}\``,
      "",
      `Still to sign: ${missing.map((login) => `@${login}`).join(", ")}`
    )
  if (unlinked.length > 0)
    lines.push(
      "",
      `Commits ${unlinked.join(", ")} use an email that is not on any GitHub account. Add that email to your account, or re-author the commits, then comment \`${RECHECK}\`.`
    )
  return lines.join("\n")
}

async function loadSignatures(github, { owner, repo }) {
  try {
    const { data } = await github.rest.repos.getContent({
      owner,
      repo,
      path: FILE,
      ref: BRANCH,
    })
    const json = Buffer.from(data.content, "base64").toString("utf8")
    return { sha: data.sha, signed: JSON.parse(json).signed ?? [] }
  } catch (error) {
    if (error.status === 404) return { sha: undefined, signed: [] }
    throw error
  }
}

/** Adds a signature, rereading and retrying when another run wrote first. */
async function addSignature(github, where, entry, pr) {
  for (let attempt = 1; ; attempt++) {
    const file = await loadSignatures(github, where)
    if (file.signed.some((s) => s.id === entry.id)) return file.signed
    const next = { signed: [...file.signed, entry] }
    try {
      await github.rest.repos.createOrUpdateFileContents({
        ...where,
        path: FILE,
        branch: BRANCH,
        sha: file.sha,
        message: `chore(cla): ${entry.login} signs CLA ${VERSION} in #${pr.number}`,
        content: Buffer.from(JSON.stringify(next, null, 2) + "\n").toString(
          "base64"
        ),
      })
      return next.signed
    } catch (error) {
      if (attempt >= 5 || ![409, 422].includes(error.status)) throw error
    }
  }
}

/**
 * Checks the pull requests by number: records a signature when the event
 * is a signing comment and `canSign` (only the job allowed to write
 * contents passes it), posts the CLA status on each head commit (success
 * only when every pull request with that head passes) and keeps the bot's
 * comment on each up to date.
 */
export async function check({ github, context, numbers, allowlist, canSign }) {
  const where = context.repo
  const claUrl = `https://github.com/${where.owner}/${where.repo}/blob/${context.payload.repository.default_branch}/CLA.md`
  const allowed = parseAllowlist(allowlist)

  const prs = []
  for (const number of numbers) {
    const { data: pr } = await github.rest.pulls.get({
      ...where,
      pull_number: number,
    })
    if (pr.state !== "open") continue
    const commits = await github.paginate(github.rest.pulls.listCommits, {
      ...where,
      pull_number: pr.number,
      per_page: 100,
    })
    prs.push({ pr, need: signersOf(pr, commits, allowed) })
  }
  if (prs.length === 0) return []

  let { signed } = await loadSignatures(github, where)
  const comment = context.payload.comment
  if (canSign && comment) {
    const target = prs.find(
      (p) => p.pr.number === context.payload.issue?.number
    )
    const entry =
      target && signatureFrom(comment, target.pr, target.need.signers, signed)
    if (entry) signed = await addSignature(github, where, entry, target.pr)
  }

  let results = prs.map((p) => ({ ...p, ...verdict(p.need, signed) }))
  // A signature may have landed from another run since the file was read:
  // read it again before saying anyone is missing.
  if (results.some((r) => !r.ok)) {
    ;({ signed } = await loadSignatures(github, where))
    results = prs.map((p) => ({ ...p, ...verdict(p.need, signed) }))
  }

  const heads = new Map()
  for (const r of results)
    heads.set(r.pr.head.sha, [...(heads.get(r.pr.head.sha) ?? []), r])
  for (const [sha, group] of heads) {
    const failing = group.filter((r) => !r.ok)
    const missing = new Set(failing.flatMap((r) => r.missing))
    await github.rest.repos.createCommitStatus({
      ...where,
      sha,
      context: "CLA",
      state: failing.length === 0 ? "success" : "failure",
      description:
        failing.length === 0
          ? "Everyone has signed the CLA"
          : missing.size > 0
            ? `Waiting for ${missing.size} signature(s)`
            : "Some commits are not linked to a GitHub account",
      target_url: claUrl,
    })
  }

  for (const r of results) {
    const comments = await github.paginate(github.rest.issues.listComments, {
      ...where,
      issue_number: r.pr.number,
      per_page: 100,
    })
    const previous = comments.find(
      (c) => c?.user?.login === BOT && c?.body?.startsWith(MARK)
    )
    const body = commentBody(r, claUrl, !!previous)
    if (!body || previous?.body === body) continue
    if (previous)
      await github.rest.issues.updateComment({
        ...where,
        comment_id: previous.id,
        body,
      })
    else
      await github.rest.issues.createComment({
        ...where,
        issue_number: r.pr.number,
        body,
      })
  }
  return results.map((r) => ({ number: r.pr.number, ok: r.ok }))
}
