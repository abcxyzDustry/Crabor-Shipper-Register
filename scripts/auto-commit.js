// Auto-commit cho CRABOR — chay sau moi thay doi file trong thu muc nay.
// Tiet kiem: bo qua .git, node_modules, dist, build, _exptest, file tam.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Git chay hook voi cwd = thu muc goc repo, nen lay ROOT tu process.cwd().
// Dung __dirname se tro ve thu muc scripts/ — khong phai repo nao.
const ROOT = process.cwd();
const IGNORE = new Set([
  'node_modules', 'dist', 'build', 'out', '.expo', '.expo-shared',
  '_exptest', '_expo_test', '.git', 'coverage', '.next', '.turbo',
]);

const SECRET_PATTERNS = [
  /mongodb\+srv:\/\/[^:\s]*:[^@\s]{6,}@/,
  /\bsk-[A-Za-z0-9]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bAIza[A-Za-z0-9_-]{30,}/,
  /\bpayos_[A-Za-z0-9_-]{20,}/,
  /\bcrabor-desktop-[A-Za-z0-9]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

// Secret KHONG duoc bao gio vao git — chan o tang commit, khong chi o .gitignore.
const SECRET_FILES = new Set([
  '.env', 'app-config.json', 'credentials.json',
]);

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (e.isFile()) acc.push(p);
  }
  return acc;
}

function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function scanForSecrets() {
  // 1. File ten cam — du chua bi git add
  const all = walk(ROOT);
  const bad = [];
  for (const f of all) {
    const base = path.basename(f).toLowerCase();
    if (SECRET_FILES.has(base)) continue; // se bi .gitignore lo, kiem tra o buoc 2
  }
  // 2. File se bi git add — dung `git add -A` roi kiem tra staged
  const staged = git('diff', '--cached', '--name-only').split('\n').filter(Boolean);
  for (const rel of staged) {
    const base = path.basename(rel).toLowerCase();
    if (SECRET_FILES.has(base)) {
      bad.push(`${rel}  (ten file bi cam)`);
      continue;
    }
    let content;
    try { content = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { continue; }
    if (/\.(png|jpe?g|gif|webp|ico|exe|dll|zip|ttf|woff2?|mp4|pdf)$/i.test(rel)) continue;
    for (const re of SECRET_PATTERNS) {
      if (re.test(content)) { bad.push(`${rel}  (khop mau secret)`); break; }
    }
  }
  return bad;
}

function main() {
  let out;
  try { out = git('status', '--porcelain'); } catch { process.exit(0); }
  if (!out) process.exit(0);

  // Stage thay doi
  git('add', '-A');

  // Gate: co secret thi bo stage, khong commit
  const bad = scanForSecrets();
  if (bad.length) {
    git('reset');
    console.error('[auto-commit] DA BO - phat hien secret, khong commit:\n  ' + bad.join('\n  '));
    process.exit(1);
  }

  const msg = process.argv[2] || `chore(auto): cap nhat ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  let committed = false;
  try {
    git('commit', '-m', msg);
    committed = true;
    console.log('[auto-commit] ' + msg);
  } catch (e) {
    console.log('[auto-commit] khong co gi de commit');
  }

  if (committed || process.argv.includes('--push')) doPush();
}

// ── Push ───────────────────────────────────────────────────────────────────
// Push sau khi commit. That bai (offline, sai remote) thi bao loi roi bo qua —
// khong lam commit that bai mat.
function doPush() {
  let branch;
  try { branch = git('rev-parse', '--abbrev-ref', 'HEAD'); } catch { return; }
  if (!branch || branch === 'HEAD') return; // detached HEAD: khong push

  let hasRemote;
  try { hasRemote = !!git('remote'); } catch { return; }
  if (!hasRemote) {
    console.log('[auto-push] bo qua - repo chua co remote');
    return;
  }

  // Chi push khi co commit chua day len
  const unpushed = (() => {
    try {
      return git('log', `@{u}..HEAD`, '--oneline').split('\n').filter(Boolean).length;
    } catch { return 0; } // chua co upstream -> se push tao branch moi
  })();

  if (!unpushed) return;

  try {
    execFileSync('git', ['push'], {
      cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000,
    });
    console.log(`[auto-push] ${branch}: da push ${unpushed} commit len origin`);
  } catch (e) {
    const err = (e.stderr ? e.stderr.toString() : '') + (e.stdout ? e.stdout.toString() : '');
    console.log('[auto-push] that bai (commit da luu local, chua len GitHub):');
    console.log('  ' + err.trim().split('\n').slice(0, 3).join('\n  '));
  }
}

main();