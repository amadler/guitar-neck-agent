---
name: close-backlog-item
description: Close a completed backlog item: verify, archive plan, update CHANGELOG, maintenance commit.
---

# Close Backlog Item

Use this skill after a backlog item has been implemented, reviewed, and merged.

**Run only after merge to the default branch is complete.**

## 1. Preflight

1. Identify the backlog item (P##) from context
2. Read its entry in BACKLOG.md
3. Check that the feature branch was merged (not deleted)
4. Ensure you are on the default branch

## 2. Verification

Run these checks and report results:

1. **Build**: npm run build — must succeed
2. **Tests**: npm test — must pass
3. **Documentation**: Check if README.md or PRODUCT_OVERVIEW.md needs updates
4. **Linked plan**: Check if the BL entry links to a plan in /plans/

If any check fails, report and STOP — do not close the item.

## 3. Mark BACKLOG.md as DONE

Update the BL entry status:

```md
## Status

DONE — implemented on branch feature/PXX-*, merged YYYY-MM-DD
```

Use the updating-backlog skill for this.

## 4. Archive Plan (if exists)

If the BL entry links to a plan file in /plans/:

1. Check for existing archives: archived-plans_*.zip
2. Find the most recent archive
3. If it exists and was created within the last 30 days, reuse it
4. If none exists or the newest is older than 30 days, create a new one:
   - Name: archived-plans_YYYY-MM-DD.zip (today's date)
5. Add the plan file to the archive (preserve relative path)
6. Verify ZIP integrity
7. Delete the original plan file from /plans/
8. Update the BL entry link to point to the archive if needed

Rules:
- Max ONE archive per 30-day period
- Never archive ADRs
- Never archive incomplete plans
- Verify ZIP before deleting originals
- Never delete existing archives

## 5. Update CHANGELOG.md

Add an entry under ## Unreleased:

```md
## Unreleased

### Added / Changed / Fixed
- **PXX: Title** — brief description ([BACKLOG.md](BACKLOG.md))
```

Use the appropriate category:
- **Added** for new features
- **Changed** for modifications
- **Fixed** for bug fixes
- **Removed** for deletions

## 6. Maintenance Commit (local only, no push)

Before committing, follow the Git staged review workflow:

1. Stage changes: git add BACKLOG.md CHANGELOG.md (and any other maintenance files)
2. Review staged diff: git diff --cached
3. Present staged changes to the user for approval
4. Only commit after user approval: git commit -m "Close PXX: Title"

Allowed files ONLY:
- BACKLOG.md
- CHANGELOG.md
- README.md (if updated)
- PRODUCT_OVERVIEW.md (if updated)
- plans/* (removal of completed plans)
- archived-plans_*.zip (addition or update)

Do NOT push the default branch.

## 7. Checklist (BEFORE attempt_completion)

```
[OK] Close complete: PXX (title)
   - Build: [OK]/[FAIL]
   - Tests: [OK]/[FAIL] (N passed)
   - BL marked DONE: [OK]
   - Plan archived: [OK]/N/A (to archive)
   - CHANGELOG updated: [OK] (## Unreleased)
   - Documentation updated: [OK]/N/A
   - Maintenance commit: [OK] (staged review done, local only, no push)
```
