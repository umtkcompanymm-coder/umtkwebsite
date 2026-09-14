#!/usr/bin/env node
// ============================================================
//  npm audit allowlist runner — CI audit job with waiver support
// ============================================================
//  Usage:  node scripts/audit-allowlist.mjs
//  (run from repo root; reads .github/audit-allowlist.json)
//
//  For each lockfile tree (root / server / client):
//    1. Run `npm audit --json` in that directory.
//    2. Report every vulnerability NOT allowlisted → script fails.
//    3. Waive allowlisted advisories — but only if the entry is valid:
//       · schema fields present (id, package, path, reason, added, expires)
//       · `expires` is in the future (expired → hard fail, forces re-review)
//       · the advisory actually appears in that tree's audit output
//         (stale entry — advisory already fixed → hard fail, clean it up)
//
//  Exit codes: 0 = all remaining vulnerabilities are validly waived (or none)
//              1 = new/unwaived vulnerabilities, invalid entries, expired
//                  waivers, or stale waivers
// ============================================================

import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = process.cwd();
const ALLOWLIST_PATH = path.join(ROOT, '.github', 'audit-allowlist.json');
const TREES = ['root', 'server', 'client'];
const TREE_DIR = { root: '.', server: 'server', client: 'client' };
const MAX_WAIVER_DAYS = 90;

const red = (s) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;
const green = (s) => `\x1b[32m${s}\x1b[0m`;

let failed = false;

function fail(msg) {
  console.error(red(`  ✖ ${msg}`));
  failed = true;
}
function warn(msg) {
  console.warn(yellow(`  ⚠ ${msg}`));
}

// ---------------- allowlist loading + schema validation ----------------

function loadAllowlist() {
  if (!existsSync(ALLOWLIST_PATH)) {
    console.error(`Allowlist file not found: ${ALLOWLIST_PATH}`);
    process.exit(1);
  }
  let doc;
  try {
    doc = JSON.parse(readFileSync(ALLOWLIST_PATH, 'utf8'));
  } catch (e) {
    console.error(`Allowlist file is not valid JSON: ${e.message}`);
    process.exit(1);
  }
  const advisories = Array.isArray(doc.advisories) ? doc.advisories : null;
  if (!advisories) {
    fail('allowlist must contain an "advisories" array');
    return [];
  }

  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  const valid = [];
  for (const [i, a] of advisories.entries()) {
    const where = `advisories[${i}]`;
    const id = String(a.id || '').trim();
    const key = `${id}@${a.package}@${a.path}`;
    if (seen.has(key)) fail(`${where}: duplicate entry ${key}`);
    seen.add(key);

    for (const f of ['id', 'package', 'path', 'reason', 'added', 'expires']) {
      if (!String(a[f] || '').trim()) fail(`${where} (${id || '?'}): missing required field "${f}"`);
    }
    if (!id) continue;
    if (!TREES.includes(a.path)) fail(`${where} (${id}): "path" must be one of ${TREES.join(' | ')} (got "${a.path}")`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.expires || '')) {
      fail(`${where} (${id}): "expires" must be an ISO date (YYYY-MM-DD)`);
    } else if (a.expires <= today) {
      fail(`${where} (${id}): waiver EXPIRED on ${a.expires} — fix if possible or renew with a fresh reason`);
    } else {
      const days = Math.round((new Date(a.expires) - new Date(today)) / 86400000);
      if (days > MAX_WAIVER_DAYS) fail(`${where} (${id}): expires ${days} days ahead — max ${MAX_WAIVER_DAYS} days (rolling re-review)`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.added || '')) warn(`${where} (${id}): "added" is not an ISO date (YYYY-MM-DD)`);
    valid.push(a);
  }
  return valid;
}

// ---------------- npm audit parsing ----------------

function collectVulns(tree) {
  const dir = path.join(ROOT, TREE_DIR[tree]);
  // npm.cmd can't be spawned directly on Windows — it needs a shell. Passing the
  // whole command as one string with empty args avoids Node's DEP0190 warning
  // (args passed alongside shell:true are concatenated unescaped).
  const win = process.platform === 'win32';
  const cmd = win ? 'npm audit --json' : 'npm';
  const args = win ? [] : ['audit', '--json'];
  let raw;
  try {
    raw = execFileSync(cmd, args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: win });
  } catch (e) {
    // npm audit exits non-zero when vulns exist — output is still valid JSON on stdout
    if (!e.stdout) {
      fail(`${tree}: npm audit could not run — ${e.message}`);
      return null; // no audit data — staleness check must be skipped for this tree
    }
    raw = e.stdout;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    fail(`${tree}: npm audit output is not valid JSON`);
    return null;
  }
  // npm v7+ shape: vulnerabilities[name].via[] — via items are either advisory objects
  // ({ source, title, url, severity }) or plain dep-range strings (indirect chains)
  const out = [];
  for (const [name, v] of Object.entries(data.vulnerabilities || {})) {
    if (v.severity === 'none') continue;
    const advisories = [];
    for (const via of v.via || []) {
      if (via && typeof via === 'object' && via.source) {
        advisories.push({ id: via.url?.match(/GHSA-[\w-]+/)?.[0] || `source:${via.source}`, title: via.title || '' });
      }
    }
    out.push({ name, severity: v.severity, range: v.range || '', fixAvailable: Boolean(v.fixAvailable), advisories });
  }
  return out;
}

// ---------------- main ----------------

const allowlist = loadAllowlist();
const now = new Date().toISOString().replace('T', ' ').slice(0, 16);

const waived = new Set(); // indexes into `allowlist` that matched ≥1 real vulnerability

for (const tree of TREES) {
  console.log(`\n▶ npm audit — ${tree}${tree === 'root' ? ' (shared/)' : ''}`);
  const vulns = collectVulns(tree);
  if (vulns === null) continue; // audit itself failed — already reported above
  if (!vulns.length) {
    console.log(green('  ✔ 0 vulnerabilities'));
  }

  for (const v of vulns) {
    const ids = v.advisories.map((a) => a.id);
    const waivers = allowlist
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => a.path === tree && (ids.includes(a.id) || a.package === v.name));
    if (waivers.length) {
      for (const { a: w, i } of waivers) {
        waived.add(i);
        console.log(yellow(`  ⊘ WAIVED ${w.id} — ${v.name} (${v.severity}) — ${w.reason} [until ${w.expires}]`));
      }
      continue;
    }
    const label = ids.length ? ids.join(', ') : v.name;
    fail(`${v.name} (${v.severity}, ${v.range}) — ${label}${v.fixAvailable ? ' — fix available: npm audit fix' : ' — no direct fix'}`);
  }

  // Stale-waiver guard: an entry aimed at this tree whose advisory no longer
  // appears in the audit output has been fixed upstream — force its removal so
  // the list can't silently rot. (Skipped when the audit produced no data.)
  for (const [i, a] of allowlist.entries()) {
    if (a.path === tree && !waived.has(i)) {
      fail(`stale waiver ${a.id} (${a.package}) — advisory no longer present in the ${tree} audit output; remove the entry`);
    }
  }
}

console.log(`\n${failed ? red('✖ audit FAILED') : green('✔ audit PASSED')} — ${now}`);
console.log(`  Allowlist: ${ALLOWLIST_PATH} (${allowlist.length} active entr${allowlist.length === 1 ? 'y' : 'ies'})`);
console.log('  Policy: fix first → allowlist last resort (max 90 days, auto-expires).');
if (failed) process.exit(1);
