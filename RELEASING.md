# Releasing Dues

There is one channel: a release is a `vX.Y.Z` tag equal to the version in
`package.json`. A pre-release tag (`v1.4.0-rc.1`) fails the release
workflow, so it never publishes an image, let alone moves `latest`. A tag
builds everything; nothing reaches installs until a person publishes the
draft. `docs/architecture.md` ("Updates") explains
why it works this way.

## Steps

1. **Bump the version** on `main`, with CI green:

   ```bash
   npm version 1.4.0 --no-git-tag-version   # package.json and the lock
   git commit -am "chore: release 1.4.0" && git push
   ```

2. **Tag it.** The release workflow fails if the tag and `package.json`
   disagree.

   ```bash
   git tag v1.4.0 && git push origin v1.4.0
   ```

   `release.yml` runs the CI checks, pushes the multi-arch image to
   `ghcr.io/nobottomline/dues` as `1.4.0` only, builds
   `dues-1.4.0-linux-x64.tar.gz` and `dues-1.4.0-linux-arm64.tar.gz`
   (starting the x64 one as a check), and drafts the release with them, `SHA256SUMS` and `dues-build.json`.
   `latest` and `1.4` do not move yet: anyone running
   `docker compose pull` would otherwise take a build nobody announced,
   without the updater's backup and migration.

3. **First release only: make the GHCR package public.** GHCR creates a new
   container package as private even for a public repository; if left private,
   anonymous `docker pull ghcr.io/nobottomline/dues` and in-app updates for
   Docker installs fail. After `release.yml` finishes and before publishing the
   draft, open the `dues` package under `nobottomline` on GitHub → **Package
   settings** → **Danger Zone** → **Change visibility** → **Public** (GitHub
   has no REST API endpoint to change package visibility). Under **Manage
   Actions access**, confirm `nobottomline/dues` has **Write** access (it does
   by default because this repository's workflow created the package). Then
   verify anonymous access without GHCR credentials (logged out, or with
   `DOCKER_CONFIG=$(mktemp -d)`):

   ```bash
   docker manifest inspect ghcr.io/nobottomline/dues:0.1.0
   ```

4. **Write the notes** in the draft, for the people who run Dues: what
   changed for them and anything they must do. Admins read them in the
   app. Two markers, as HTML comments GitHub does not show, change what
   installs do; the app never shows them:

   - `<!-- dues:security -->`: the release fixes a security problem. The
     notice is louder; the update is still not automatic.
   - `<!-- dues:min-upgrade-from 1.2.0 -->`: versions older than 1.2.0
     must update to 1.2.x first (a migration needs a step between).

   Any other `dues:` marker fails the signing, so a typo cannot pass
   silently.

5. **Publish** it, not as a pre-release. `release-publish.yml` checks the
   assets and the image, signs `dues-release.json` and attaches it, then
   points the image's `1.4` tag at it if it is the highest published 1.4.x
   and `latest` if it is the highest of all. Until the file is attached,
   installs see nothing new.

### A fix for an older line

Tagging `v1.2.5` after `v1.3.0` is out works the same way, but the draft
is created as not the latest release and the publish workflow keeps
GitHub's latest on 1.3.0. Leave "Set as the latest release" unticked when
publishing it (the workflow puts latest back on 1.3.0 either way): installs
read the file of the latest release, so moving it back would offer older
installs 1.2.5 instead of 1.3.0. Only the image's `1.2` tag moves;
`latest` stays.

## What people then see

Each server checks about ten minutes after it starts and then once a day,
so within a day or so its admins see the new version and the notes in the app.
Where an updater runs (the Docker sidecar or the systemd unit), the Update
button backs up, migrates and switches versions, and rolls back by itself
if the new one does not start. Elsewhere the admin sees the commands to
update by hand.

## Afterwards

- **Fixing the notes.** Edit the release, then sign again:
  `gh workflow run release-publish.yml -f tag=v1.4.0`. The signing code,
  the trusted keys and everything signed come from the tag and its
  release run, never from `main`. That run's build record is kept 90
  days; an older release is not signed again but replaced by a new patch.
- **Withdrawing a bad release.** Migrations only go forward: installs that
  updated keep it, so the way out for them is a fixed patch version. To
  stop more servers from taking it, make the previous good release the
  latest again and point the image tags back:

  ```bash
  gh release edit v1.4.0 --prerelease
  gh release edit v1.3.2 --latest
  docker buildx imagetools create -t ghcr.io/nobottomline/dues:latest \
    ghcr.io/nobottomline/dues@<digest from v1.3.2's dues-build.json>
  # and :1.4 to the previous 1.4.x, if there is one
  ```

  Servers then read 1.3.2's file: those still on an older version are
  offered 1.3.2, the rest see nothing new. Deleting `dues-release.json`
  from the bad release works too, but offers nothing at all until the fix.
  Either way a server learns it at its next check (daily, or when an admin
  presses Check now) and drops the offer; one that never checked in
  between never sees the bad version. An update an admin already started
  is not stopped.

## Setting up the repository once

- Environment `release` with the secret `DUES_RELEASE_KEY`: the `ci`
  signing key as a PKCS#8 PEM. Allow it only for `v*` tags and `main`
  (a manual re-sign runs the workflow from `main`, the code from the tag);
  a required reviewer makes every announcement a deliberate act.
- Protect `v*` tags so only maintainers create or move them.
- Keep GitHub's immutable releases off: `dues-release.json` is attached
  after publishing.

### Why the signature can be trusted

Release assets can be replaced by anyone with write access, so nothing
signed is taken from them on trust. The image digest, the tarball hashes
and the Node floor come from the `build-info` artifact of the tag's own
release run, found by the commit the tag points at; the image must be this
repository's; the tarballs on the release must match those hashes byte for
byte. The signing code and the trusted keys are built from the tag, in a
job without the key, into one file with no dependencies, so the job that
holds the key installs and runs no packages.

## Keys

Installs trust the public keys in `server/update/release.ts`: `ci`, the
secret above, and `offline`, kept off GitHub. The signing script refuses a
key that is not in that list.

- A new key is added to the list in a release before it signs anything,
  since only installs running that release will trust it.
- A key stays in the list while installs may still rely on it.
- The keys checked are those of the tag being signed: a key can sign
  only releases whose code already lists it.
- If the `ci` key leaks or is lost: delete the secret, and ship a release
  that adds a new key (and drops a leaked one), signed with the offline key
  on your own machine, from the tag's code:

  ```bash
  tag=v1.4.1
  git checkout "$tag"
  commit=$(git rev-parse "$tag^{commit}")
  run=$(gh run list -w release.yml -e push -b "$tag" -s success \
    --json databaseId,headSha --jq "map(select(.headSha == \"$commit\"))[0].databaseId")
  gh run download "$run" -n build-info -D build
  gh release view "$tag" --json tagName,body,publishedAt,url,isDraft,isPrerelease > gh.json
  gh release download "$tag" -D assets -p 'dues-*.tar.gz'
  node scripts/release-manifest.mjs sign --build build/dues-build.json \
    --assets assets --github-release gh.json --commit "$commit" \
    --key-file offline.pem --out dues-release.json
  gh release upload "$tag" dues-release.json --clobber
  ```

## Verifying an image

`release.yml` signs each GHCR image digest keylessly through GitHub OIDC with
Cosign v3. Verify an image (by version tag or `@sha256:<digest>` from
`dues-build.json`) with Cosign v3:

```bash
cosign verify ghcr.io/nobottomline/dues:<version> \
  --certificate-identity-regexp '^https://github\.com/nobottomline/dues/\.github/workflows/release\.yml@refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Cosign v3 writes signatures in the Sigstore bundle format, stored on GHCR under
the OCI referrers tag schema (`sha256-<hex>`) rather than v2's `.sig`. On
Cosign v2 (2.6+), pass `--new-bundle-format`.

Release tarballs carry GitHub build provenance attestations:

```bash
gh attestation verify dues-<version>-linux-x64.tar.gz --repo nobottomline/dues
```

## Trying it locally

```bash
node scripts/release-tarball.mjs --build          # release/*.tar.gz, SHA256SUMS
node scripts/release-manifest.mjs build-info --image ghcr.io/nobottomline/dues \
  --digest sha256:<64 hex> --commit "$(git rev-parse HEAD)" \
  --assets release --out release/dues-build.json
# gh.json as above, or written by hand; a throwaway Ed25519 key:
node -e "process.stdout.write(require('crypto').generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}))" > /tmp/test-key.pem
node scripts/release-manifest.mjs sign --build release/dues-build.json \
  --github-release gh.json --assets release --commit "$(git rev-parse HEAD)" \
  --key-file /tmp/test-key.pem --trust-test-key --out /tmp/dues-release.json
node scripts/release-manifest.mjs verify /tmp/dues-release.json   # shipped keys
```

`--trust-test-key` signs with a key installs do not know; `verify` then
fails, as an install would. It refuses to run in GitHub Actions.
