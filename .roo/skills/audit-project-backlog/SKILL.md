---
name: audit-project-backlog
description: Audit and reconcile backlog, changelog, plans, tests, and project documentation.
---

# Audit Project Backlog

Perform periodic project cleanup and consistency audit.

**Run only in Architect Mode.**

## 1. Preflight

Inspect:
- BACKLOG.md
- CHANGELOG.md
- README.md
- PRODUCT_OVERVIEW.md
- relevant ADRs and ./plans/*
- implementation and tests as needed

## 2. Reconcile backlog

For each relevant backlog item:
- Verify its actual implementation status against code, tests, and requirements
- Identify OPEN items that are already completed
- Check whether completed items have appropriate tests and documentation
- Move confirmed completed items to CHANGELOG.md
- Preserve item IDs and summarize outcomes concisely
- Detect duplicates and contradictions

## 3. Reconcile plans and ADRs

Inspect ./plans/* and relevant ADRs:
- Ensure unfinished plans are represented in BACKLOG.md
- Add missing items with a short description and relative link to the source
- Verify completion against actual implementation
- Report inconsistencies between architecture decisions and implementation

## 4. Documentation

Verify that significant completed changes are reflected where relevant:
- README.md — keep compact
- PRODUCT_OVERVIEW.md — reflect current product behavior
- CHANGELOG.md — record completed work

## 5. Archive completed plans

Archive only plans whose completion has been verified.

Use a ZIP archive in the project root:
archived-plans_YYYY-MM-DD.zip

Rules:
- Create at most one new archive within any 30-day period
- Name the archive using its initial creation date
- Reuse an existing archive created within the previous 30 days
- Preserve relative paths within the archive
- Do not duplicate or silently overwrite archived entries
- Verify ZIP integrity and contents before removing originals
- Update references to archived plans in project documentation
- Delete original plan files only after successful verification
- Never archive incomplete or uncertain plans
- Do not archive ADRs

## 6. Scope and safety

This is a maintenance task, not an implementation task.
- Do not implement missing features or tests
- Do not refactor unrelated code
- Do not infer completion from filenames or status labels alone
- Leave uncertain items unchanged and report them
