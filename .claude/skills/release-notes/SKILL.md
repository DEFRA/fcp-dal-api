---
name: release-notes
description: Generate release notes for the current git repo between two versions (e.g. "release notes from 2.28.1 to 2.31.1", "what changed since v1.4.0", "changelog for the last few releases"). Uses release tags on the default branch, so it works whether or not the project bumps package.json. Writes a newest-first, per-version markdown summary to release-notes/. Use this whenever the user asks for release notes, a changelog, or a summary of what shipped between versions, even if they don't say "release notes" explicitly.
---

# Release notes

Produce a markdown summary of what changed in each release of the current repo in a range the user gives.

## How releases map to commits

Every release is a semver tag (optionally `v`-prefixed) on a commit on the default branch (usually `main`). A release's changes are the first-parent commits between the previous release tag and its own tag. In squash-merge repos that's one commit per release, and its subject and body describe the whole release. That makes the commit log enough: don't inspect diffs.

Only tags on the default branch's first-parent history count as mainline releases. Tags elsewhere, such as hotfix branches, dev or test builds, and commits that were rebased away, are reported separately so you can decide what to do with them (see step 3).

## Steps

1. **Pin down the range.** Both ends are inclusive: "2.28.1 to 2.31.1" includes sections for 2.28.1 and 2.31.1. If the user gives only a start ("since 2.30.0"), use the newest release as the end. If they give no versions at all, ask for them. If tags look stale, suggest `git fetch --tags` rather than guessing.

2. **Get the commits.** Run from the repo root:

   ```bash
   .claude/skills/release-notes/scripts/releases.sh <from> <to>
   ```

   For each release in range, newest first, it prints `=== <tag>\t<sha>` followed by every commit in that release as `--- <short sha>` plus the full commit message. Run it with no arguments to list every mainline release tag. That helps when the user is vague about the range or you need to see what exists. It detects the default branch from `origin/HEAD` and falls back to `main`. Set `REF=<branch>` to override that.

3. **Handle off-branch tags.** Lines starting `OFF-BRANCH: <tag>\t<sha>\t<subject>` are in-range tags that aren't on the default branch.
   - Hotfix releases (the subject or tag suggests a hotfix, typically a patch bump of an earlier mainline version) really shipped. Include each one as its own section in version order, marked `(hotfix, not on main)`. Build it from `git log -1 --format=%B <sha>`.
   - Dev builds, test tags and similar experiments (subjects like "temp:", "diagnostic", "test:", odd prefixes or pre-release suffixes) didn't ship as releases. Leave them out, but mention them in your chat summary to the user in case they matter.
   - If you can't tell which kind a tag is, ask.

4. **Check for gaps.** Sometimes a version number never appears at all, for example nothing between `2.22.3` and `2.24.0`. Flag a gap like that in the notes instead of silently leaving it out, so a reader doesn't assume a section is missing. Also check that `<from>` and `<to>` both exist as tags. If one doesn't, say so and use the closest real release.

5. **Write the notes.** Use one section per release, newest first:
   - Start each release heading with an icon for the size of the version bump: 💥 major, ✨ minor, 🐛 patch, e.g. `## ✨ 2.72.0`. Work out the bump by comparing the release's version with the previous (older) release, not from commit prefixes: a change in the first number is major, a change in the second is minor, and anything else is patch. If there's a gap (e.g. 2.22.3 → 2.24.0), compare with the release that actually came before. For the oldest release in the range, get its predecessor from the tag list that `releases.sh` prints with no arguments. If there is no earlier release at all, go by the version's shape: `X.0.0` is major, `X.Y.0` is minor, otherwise patch. For a hotfix, compare with the mainline release it patches (usually 🐛).
   - If a commit's subject line (its title, not the body) contains a Jira ticket matching `FCPDAL-[0-9]+`, add it to the release heading in brackets, e.g. `## ✨ 2.72.0 (FCPDAL-123)`. If a release's commits mention several different tickets, list each once in the order they appear, comma-separated: `## ✨ 2.72.0 (FCPDAL-123, FCPDAL-130)`. With no ticket in any subject, leave the heading as just the icon and version. For a hotfix, put the ticket first: `## 🐛 2.31.2 (FCPDAL-123) (hotfix, not on main)`.
   - If a release is a Dependabot change, add `(dependabot)` to the heading after any ticket, e.g. `## 🐛 2.71.6 (dependabot)`. A commit is from Dependabot when its message has a `Signed-off-by: dependabot[bot]` or `Co-authored-by: dependabot[bot]` line (or `git log -1 --format=%an <sha>` gives `dependabot[bot]`). Only mark the release if every commit in it, apart from left-out housekeeping, is from Dependabot. For a hotfix, it goes before the hotfix marker: `## 🐛 2.31.3 (dependabot) (hotfix, not on main)`.
   - Put a squash-merge subject line (usually with its PR number, e.g. `feat: add service version to response header (#282)`) as a line under the heading. If a release has several commits, give each commit's changes as bullets and leave out the subject line.
   - Turn the body's `* ...` lines into bullets. Keep the conventional-commit prefixes (`feat:`, `fix:`, `chore:`). Tidy the wording lightly, but don't invent detail that isn't in the messages.
   - Leave out pure housekeeping such as "version", "bumped version", "lint", "merge main", and version-bump-only commits. They say nothing about the release.
   - For a merge commit with a thin message ("Merge pull request #12 from …"), use the PR title from its body. If that's still not enough, look at `git log --no-merges <prev-tag>..<tag>` for the detail.
   - If a commit is a single line with no body, a single bullet is enough.

6. **Save the file** to `release-notes/release-notes-<from>-to-<to>.md` in the repo root (not `notes/`; this takes precedence over any general rule about where notes go). Create the `release-notes/` directory if it doesn't exist (`mkdir -p release-notes`). Use the versions as the user gave them. If the file already exists, check with the user before overwriting it. Then tell the user the path and give a short summary: how many releases, hotfixes included, tags skipped, and any gaps.

## Output format

```markdown
# Release Notes: 2.28.1 → 2.31.1

Key: 💥 major · ✨ minor · 🐛 patch

## 🐛 2.31.1

- fix: no auth header is needed on datasource construction — only when an upstream call is attempted (#287)
- fix: added acceptance test to guard against re-introducing the issue

## ✨ 2.31.0 (FCPDAL-425)

FCPDAL-425 functions for internal user (#286)

- Added permitted functions for internal users

## ✨ 2.30.0

feat: add service version to response header (#282)

- feat: read CDP-supplied `SERVICE_VERSION` env variable into config
- feat: include `x-dal-service-version` header in all responses

## 🐛 2.29.1 (dependabot)

build(deps): bump mongodb from 7.9.1 to 7.10.0 (#281)
```

A hotfix and a version gap look like this:

```markdown
## 🐛 2.31.2 (hotfix, not on main)

hotfix: dispatcher agent reuse and diagnostic logging (#297) (#299)

- ...

## ✨ 2.24.0

...

> Note: there is no 2.23.x release. The version jumped from 2.22.3 to 2.24.0.
```
