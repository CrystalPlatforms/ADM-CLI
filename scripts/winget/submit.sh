#!/bin/sh
# Submits the generated winget manifest triplet to microsoft/winget-pkgs
# as a PR from the owner's fork. Runs in CI (job winget-manifest).
#
#   WINGET_TOKEN=<classic PAT with repo scope> sh scripts/winget/submit.sh \
#     0.4.1 /tmp/winget
#
# One-time setup for the owner: create a classic PAT (repo scope), add it as
# the repo secret WINGET_SUBMIT_TOKEN. The fork of winget-pkgs is created
# automatically on the first run.
set -eu

VERSION="${1:?usage: submit.sh <version> <manifest-dir>}"
MANIFEST_DIR="${2:?usage: submit.sh <version> <manifest-dir>}"
ID="CrystalPlatforms.ADM"
UPSTREAM="microsoft/winget-pkgs"
BRANCH="adm-v$VERSION"

[ -n "${WINGET_TOKEN:-}" ] || { echo "WINGET_TOKEN not set"; exit 1; }
export GH_TOKEN="$WINGET_TOKEN"
gh auth setup-git >/dev/null

# fork (no-op when it already exists), then clone UPSTREAM shallow — a fresh
# branch must be based on current main, not on a stale fork.
gh repo fork "$UPSTREAM" --clone=false >/dev/null 2>&1 || true
FORK=$(gh api user -q .login)
WORK=$(mktemp -d)
gh repo clone "$UPSTREAM" "$WORK/wp" -- --depth=1
cd "$WORK/wp"
git remote add fork "https://github.com/$FORK/winget-pkgs.git"

# Commit as the release committer (repo identity, not a bot).
git config user.name "$(git log -1 --format='%an')"
git config user.email "$(git log -1 --format='%ae')"

# winget-pkgs layout: manifests/<first-letter-lowercase>/<Publisher>/<App>/<version>/
DEST="manifests/c/CrystalPlatforms/ADM/$VERSION"
mkdir -p "$DEST"
cp "$MANIFEST_DIR"/*.yaml "$DEST/"
git checkout -b "$BRANCH"
git add "$DEST"
git commit -m "New version: $ID version $VERSION"
# --force: this pipeline is the sole owner of the branch; a rerun for the
# same version rebuilds it from scratch (upstream clone + fresh commit has no
# shared history with the previous branch, so plain force is required).
git push -u --force fork "$BRANCH" >/dev/null

# The PR persists across reruns of the same version — create only when absent.
# (gh pr view by branch name doesn't resolve cross-fork heads, so create and
# let gh report the existing PR — its message carries the PR URL.)
gh pr create -R "$UPSTREAM" \
  --head "$FORK:$BRANCH" \
  --title "New version: $ID version $VERSION" \
  --body "Automated submission from the ADM release pipeline (scripts/winget). ADM is a portable developer-environment installer: the zip ships a private Node runtime and the portable command \`adm\` (see ${DEST}/)." \
  || echo "PR already exists for $BRANCH — the branch update above refreshed it"
echo "winget submission complete ($FORK:$BRANCH)"
