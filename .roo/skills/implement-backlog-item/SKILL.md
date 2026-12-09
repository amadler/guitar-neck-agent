---
name: implement-backlog-item
description: Implement a single backlog item on an isolated feature branch.
---

# Implement Backlog Item

Use this skill to implement ONE backlog item in a dedicated coding session.

## CRITICAL: Branch Requirement

- You MUST be on a branch named feature/*, fix/*, or hotfix/* before implementing
- If you are on the default branch (master/main), STOP and create a branch first
- Branch naming: feature/PXX-name, fix/PXX-name, or hotfix/PXX-name (PXX optional)
- If you skip this step, the implementation will be REJECTED

## Preparation

### HINL: Dirty Working Tree

If the working tree is NOT clean at the start:
- STOP
- Do NOT modify files
- Do NOT stash
- Do NOT reset
- Report existing changes to the user and wait for instructions

1. Read AGENTS.md, especially its skills section
2. Apply working-with-GIT-repositories and updating-backlog
3. Perform Git preflight
4. Read the requested item from BACKLOG.md
5. Read linked plans, ADRs, and relevant documentation
6. Do not duplicate large documents in task prompts — refer to repository paths

## Isolation

- Create a separate branch: feature/PXX-short-name
- Work exclusively in this branch
- Never allow multiple tasks to modify the same branch
- Do not pull, merge, or rebase master/main

## Implementation

1. Implement only the assigned BACKLOG item
2. Follow its linked plan/ADR
3. Run relevant tests
4. Follow project documentation and backlog rules
5. Respect Git staged review and commit approval
6. You MAY push the feature branch (not the default branch)

## Completion

Return a concise result with:
- Changed files
- Test results
- Branch name
- Outstanding issues (if any)

Do not merge the branch — that happens in the Code Review + Merge step.
