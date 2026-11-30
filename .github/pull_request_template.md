## Summary

<!-- What changed and why (one or two sentences). -->

## Checks

- [ ] `node scripts/check-code-changelog.mjs --worktree` passes (entry added when code or data changed)
- [ ] `node scripts/check-arch-review-numbers.mjs` passes (54/54)
- [ ] `node scripts/check-arch-review-numbers.mjs --self-test` passes
- [ ] Client/server tests for the touched area pass (`cd client && npm test` · `cd server && npm test`)

## §1 numbers (only when they change)

The guard counts **tracked files only**, so committing a file that was untracked changes the numbers and fails CI job `arch-review-numbers` unless `docs/ARCHITECTURE-REVIEW.md` is updated in the same commit.

- [ ] If this PR adds source files under `server/src`, `client/src` or `shared/`: I previewed with `--pending=path/a.js,path/b.js`, staged them, ran `--diff` then `--update`, and committed the §1 number update together with the code.
- [ ] If this PR changes tracked code or schema: I ran `--diff` then `--update` in the same commit.
- [ ] This PR does not change any §1 input (no new source files, no code/schema change) — nothing to do here.

See `docs/TESTING-GUIDE.md` → “Architecture review §1 numbers (guard)” for the exact step-by-step. Do not hand-edit §1 numbers; `--update` refuses on ambiguous anchors instead of guessing.

## Notes

<!-- Known limitations, skipped checks, deployment notes. -->
