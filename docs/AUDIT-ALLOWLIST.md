# npm-audit allowlist — CI resilience to known, unfixable advisories

CI's **Dependency audit** job (`.github/workflows/ci.yml` → `npm-audit`) fails on **any**
new advisory at any severity across the three dependency trees (root / `server/` / `client/`).
The npm registry serves advisories live, so an advisory published *after* a lockfile lands
can turn CI red with zero code changes — that's the point. But some advisories have no
available fix: upstream hasn't released a patch, or the vulnerable code sits behind a
transitive dependency we don't control. Those would fail the build forever.

This is the escape hatch — deliberately narrow, and deliberately annoying to use.

## Policy (read before adding a waiver)

1. **Fix first.** `npm audit fix`, a semver-compatible upgrade, or `overrides` in
   `server/package.json` (see how `qs`/`uuid` were pinned) resolve most advisories.
2. **Waive only when the fix is genuinely unavailable** — no upstream release, or a fix
   exists but can't be adopted yet (breaking major, waiting on a transitive dep).
3. **Every waiver expires in ≤ 90 days.** The script hard-fails on an expired entry, so
   someone must re-review: either the fix now exists (remove the waiver and take it) or
   the risk is re-accepted with a fresh reason and a new expiry.
4. **The reason field is load-bearing.** Reviewers (and future-you) read it in CI logs.
   "temporarily ok" is not a reason. Include the blocking dependency if known
   (`fixed_by` field, optional).

## Files

| File | Role |
|---|---|
| `.github/audit-allowlist.json` | The waiver list — self-documenting via `$comment` |
| `scripts/audit-allowlist.mjs` | Runner: audits all 3 trees, waives valid entries, fails on everything else |
| `.github/workflows/ci.yml` | `npm-audit` job → `node scripts/audit-allowlist.mjs` |

## Entry format (`.github/audit-allowlist.json`)

```json
{
  "advisories": [
    {
      "id": "GHSA-xxxx-xxxx-xxxx",
      "package": "example-pkg",
      "path": "server",
      "reason": "Upstream fix pending in <dep>; no patched release yet (issue #123).",
      "added": "2026-09-11",
      "expires": "2026-12-05",
      "fixed_by": "example-pkg@2.4.0"
    }
  ]
}
```

| Field | Required | Notes |
|---|---|---|
| `id` | ✅ | Advisory ID as printed in `npm audit` output (`GHSA-…`). |
| `package` | ✅ | npm package name the advisory applies to. |
| `path` | ✅ | Which tree: `"root"` \| `"server"` \| `"client"`. |
| `reason` | ✅ | Why this is waived — shown in CI logs. |
| `added` | ✅ | ISO date (`YYYY-MM-DD`) the waiver was added. |
| `expires` | ✅ | ISO date, ≤ 90 days ahead. **Expired entry = hard CI failure.** |
| `fixed_by` | – | Expected fix (version/dep) — aids the re-review at expiry. |

## Enforcement rules (all hard failures)

The script fails the job when any of these is true:

- an audit finds a vulnerability **not** covered by a valid waiver;
- an allowlist entry is missing a required field, has a bad `path`, or is a duplicate;
- an entry's `expires` date has passed (**expired waiver = red build**, not silence);
- an entry's `expires` is more than 90 days ahead (rolling re-review cap);
- an entry is **stale** — its advisory no longer appears in that tree's audit output
  (already fixed upstream → remove the waiver, don't let the list rot).

Stale detection is per-tree and name-based fallback (`a.package === v.name`), so an entry
still waives when GitHub renames the GHSA id for the same package.

## Running locally

```bash
node scripts/audit-allowlist.mjs          # same command CI runs
```

Exit code 0 = everything clean or validly waived. Exit 1 = act on the printed lines.

## History

- 2026-09-11 — created. All three trees currently audit clean (0 vulnerabilities, the
  `qs`/`uuid` overrides in `server/package.json` holding), so the list starts empty.
