#!/usr/bin/env bash
# Lists release tags on the default branch's first-parent history, newest
# first, as "<tag>\t<sha>".
#
# With FROM and TO (inclusive, "v" prefix optional), prints each release in
# that range as "=== <tag>\t<sha>", followed by the full message of every
# first-parent commit since the previous release tag. In squash-merge repos
# that is one commit per release.
#
# Tags in the range that are not on the branch's first-parent history (e.g.
# hotfix branches) are reported as "OFF-BRANCH: <tag>\t<sha>\t<subject>".
#
# Usage: releases.sh [FROM TO]
# Env:   REF=<branch> to override the default branch detection
set -euo pipefail

from="${1#v}"
to="${2#v}"
[ -n "$from" ] && [ -z "$to" ] && { echo "usage: releases.sh [FROM TO]" >&2; exit 2; }

ref="${REF:-$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')}"
ref="${ref:-main}"

# true when $1 <= $2 (version comparison via sort -V)
version_less_than_or_equal_to() {
  [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -1)" = "$1" ]
}

version_in_range() {
  version_less_than_or_equal_to "$from" "$1" && version_less_than_or_equal_to "$1" "$to"
}

# "<commit sha> <tag>" for every semver-looking tag.
# Assumes lightweight tags, where %(objectname) is the commit sha. If annotated
# tags are ever used, %(objectname) becomes the tag object's sha and no release
# will match a commit (all get reported as OFF-BRANCH). To support them, peel
# to the commit with this format instead:
#   '%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end) %(refname:short)'
all_tags=$(git for-each-ref refs/tags \
  --format='%(objectname) %(refname:short)' |
  awk '$2 ~ /^v?[0-9]+\.[0-9]+\.[0-9]+([-+].*)?$/')

# "<tag>\t<sha>" for tagged first-parent commits on $ref, newest first
releases=$(git rev-list --first-parent "$ref" |
  awk 'NR == FNR { tags[$1] = tags[$1] ? tags[$1] " " $2 : $2; next }
       $1 in tags { n = split(tags[$1], t, " "); for (i = 1; i <= n; i++) print t[i] "\t" $1 }' \
    <(printf '%s\n' "$all_tags") -)

if [ -z "$from" ]; then
  printf '%s\n' "$releases"
  exit 0
fi

# Walk newest -> oldest; each release's commits run back to the next (older) tag
prev_tag=""
prev_sha=""
while IFS=$'\t' read -r tag sha; do
  if [ -n "$prev_tag" ] && version_in_range "${prev_tag#v}"; then
    printf '=== %s\t%s\n' "$prev_tag" "$prev_sha"
    git log --first-parent --format='--- %h%n%B' "$sha..$prev_sha"
  fi
  # Once the older tag is below FROM, nothing further back is in range
  [ -n "$prev_tag" ] && ! version_less_than_or_equal_to "$from" "${tag#v}" && { prev_tag=""; break; }
  prev_tag="$tag"
  prev_sha="$sha"
done <<< "$releases"
# The oldest release in history has no earlier tag to stop at
if [ -n "$prev_tag" ] && version_in_range "${prev_tag#v}"; then
  printf '=== %s\t%s\n' "$prev_tag" "$prev_sha"
  git log --first-parent --format='--- %h%n%B' "$prev_sha"
fi

on_branch=$(printf '%s\n' "$releases" | cut -f1)
printf '%s\n' "$all_tags" | while read -r sha tag; do
  if version_in_range "${tag#v}" && ! grep -qxF "$tag" <<< "$on_branch"; then
    printf 'OFF-BRANCH: %s\t%s\t%s\n' "$tag" "$sha" "$(git log -1 --format=%s "$sha")"
  fi
done
