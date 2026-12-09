---
name: updating-backlog
description: Create, update, complete, and archive backlog items in BACKLOG.md.
---

# Updating Backlog

Use this skill whenever creating, updating, completing, or archiving backlog items.

The project backlog is maintained in: BACKLOG.md
Completed items may be summarized in: CHANGELOG.md

## General rules

- Keep backlog items focused on one coherent problem or improvement
- Do not silently expand an existing item into unrelated work
- Preserve existing item identifiers such as P13
- Do not renumber existing items
- Prefer updating an existing item over creating a duplicate
- Keep backlog entries compact
- Do not duplicate detailed architectural reasoning that already exists in ADRs or plans

## Sources of truth

Before creating or updating a backlog item, inspect:
- README.md
- PRODUCT_OVERVIEW.md
- ADR documents
- ./plans/*

### ADRs and plans

ADR files and files under ./plans/* are read-only outside Architect mode.

If a backlog item originates from an ADR or plan, link to that source instead of copying its detailed reasoning.

## Adding a backlog item

Use this structure:

```md
# PXX: Short descriptive title

**Source:** link to plan, ADR, or other source

## Motivation

Briefly explain the problem and why it matters.

## Solution

Key points of the solution approach.

## Status

OPEN / IN PROGRESS / DONE
```

## Completing an item

When completing an item:
1. Verify the intended outcome
2. Check whether README.md needs a compact update
3. Check whether PRODUCT_OVERVIEW.md needs to reflect the newer product state
4. Update status to DONE with date and branch info
