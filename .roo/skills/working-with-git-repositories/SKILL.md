---
name: working-with-git-repositories
description: Git workflow: branch, commit, push, merge. No destructive operations without consent.
---

---

# Working with GIT Repositories

## Preflight

Before any git operation:

1. Check git status: git status
2. Determine the default branch: run `git symbolic-ref refs/remotes/origin/HEAD` or use `master` as fallback
3. Note current branch
4. Check for unstaged/uncommitted changes

### HINL: Dirty Working Tree

If the working tree is NOT clean at the start of the task:

- STOP
- Do NOT modify files
- Do NOT stash
- Do NOT reset
- Report existing changes to the user and wait for instructions

## Branch Rules

- Implementation work ALWAYS on feature branches: feature/_, fix/_, hotfix/\*
- Never implement directly on the default branch
- Branch naming: feature/PXX-name, fix/PXX-name, or hotfix/PXX-name (PXX optional)
- Create branch: git checkout -b feature/PXX-name

## Commit Workflow

1. Stage changes: git add <files>
2. Review staged diff: git diff --cached
3. Present staged changes to user for approval
4. Only commit after user approval: git commit -m "descriptive message"

## Push Rules

- You MAY push feature/fix/hotfix branches
- You MUST NEVER push the default branch
- The user pushes the default branch after manual testing

## Maintenance Commit on Default Branch

After merge, close-backlog-item may perform a local maintenance commit on the default branch.
Allowed files ONLY:

- BACKLOG.md
- CHANGELOG.md
- README.md
- PRODUCT_OVERVIEW.md
- plans/\* (removal of completed plans)
- archived-plans\_\*.zip (addition or update)

No push after maintenance commit.

## Merge Workflow

1. Switch to target: git checkout $DEFAULT_BRANCH
2. Merge: git merge feature/PXX --no-ff
3. Do NOT push

## Safety Rules

- No destructive operations (reset, rebase, force push) without explicit user consent
- No deleting branches without confirmation
- Always verify you are on the correct branch before making changes
