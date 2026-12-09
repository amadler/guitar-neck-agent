---
name: code-review
description: Review changes against project standards and specification.
---

# Code Review

Review the changes since a fixed point (commit, branch, tag, or merge-base) along two axes:

## Standards Review

Does the code follow the project's documented coding standards?
- Code style (indentation, quotes, naming conventions)
- Architecture patterns (signals, immutability, DI)
- Test coverage and quality

## Spec Review

Does the code match what the originating issue/plan asked for?
- Read the BACKLOG.md entry and linked plan
- Verify the implementation matches the spec
- Check for missing edge cases

## Process

1. Identify the review scope (branch, commit range)
2. Run both reviews
3. Report findings
4. Fix any issues found before proceeding
