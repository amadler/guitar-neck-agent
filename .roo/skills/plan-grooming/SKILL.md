---

name: plan-grooming
description: Process plans from /plans/ into well-formed BACKLOG.md entries.
---

# Plan Grooming

Use this skill when a new or updated plan exists in `/plans/` and needs a corresponding entry in `BACKLOG.md`.

**Run only in Architect Mode.**

## 1. Preflight

1. Identify the plan file: `./plans/<filename>.md`
2. Read the plan thoroughly
3. Check `BACKLOG.md` for an existing entry:
   - Search by title, P## number, or plan filename
   - If entry exists and is DONE, report: "P## is already DONE — archiving only"
   - If entry exists and is OPEN, update it instead of creating duplicate
   - If no entry exists, proceed to create one

## 2. Consistency Check

Check the plan against existing project documentation:

1. Read other plans in `./plans/*` — look for contradictions
2. Read relevant ADRs in `./docs/adr/*` — look for conflicts
3. Read `PRODUCT_OVERVIEW.md` and `README.md` — check alignment
4. Report any inconsistencies found:
   - "⚠️ Plan contradicts ADR-0003: ..."
   - "⚠️ Plan overlaps with P13: ..."
   - "✅ No conflicts found"

Do NOT block on conflicts — report them and proceed.

## 3. Create/Update BACKLOG.md Entry

Use the `updating-backlog` skill to create or update the entry.

Entry structure:

```md
# PXX: Short descriptive title

**Source:** [`plans/filename.md`](plans/filename.md)

## Motivation

Briefly explain the problem and why it matters.
Keep concise — link to plan for details.

## Solution

Key points of the solution.

## Status

GROOMED — ready for implementation
```

Rules:
- Link to the plan, do NOT duplicate its content
- Use the next available P## identifier
- Keep the entry focused and concise

## 4. Mark Plan as Groomed

Add a `## Groomed` section at the end of the plan file:

```md
## Groomed: YYYY-MM-DD

- BACKLOG.md entry: PXX
- Consistency check: ✅ (or ⚠️ with notes)
- Groomed by: plan-grooming skill
```

## 5. Checklist (BEFORE attempt_completion)

Summarize what was done:

```
✅ Plan grooming complete: <filename>
   - BACKLOG.md entry: PXX (<title>)
   - Consistency check: ✅/⚠️
   - Plan marked as groomed: YYYY-MM-DD
   - Conflicts found: <none or list>
```
