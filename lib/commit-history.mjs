import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs/promises';

const exec = promisify(execFile);
async function git(cwd, ...args) {
  const r = await exec('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 << 20, windowsHide: true });
  return r.stdout.trim();
}

async function matchingHashes(cwd, range, wanted) {
  const child = spawn('git', ['-C', cwd, 'rev-list', range], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const timer = setTimeout(() => child.kill(), 15000);
  const found = new Set();
  try {
    const finished = new Promise(resolve => { child.once('error', () => resolve(false)); child.once('close', code => resolve(code === 0)); });
    for await (const hash of createInterface({ input: child.stdout })) if (wanted.has(hash)) found.add(hash);
    if (!await finished) throw new Error('Could not read the task branch.');
    return found;
  } finally { clearTimeout(timer); }
}

export async function repositories(tasks) {
  const dirs = [...new Set(tasks.flatMap(t => [t.repositoryPath, t.cwd, t.worktree?.path]).filter(Boolean))];
  const cache = new Map();
  const locate = dir => {
    const current = path.resolve(dir);
    if (cache.has(current)) return cache.get(current);
    const result = (async () => {
      try {
        const marker = path.join(current, '.git');
        const stat = await fs.stat(marker);
        let gitDir = marker;
        if (stat.isFile()) {
          const text = await fs.readFile(marker, 'utf8');
          const match = /^gitdir: (.+)\s*$/im.exec(text);
          if (!match) return null;
          gitDir = path.resolve(current, match[1].trim());
        } else if (!stat.isDirectory()) return null;
        let common = gitDir;
        try { common = path.resolve(gitDir, (await fs.readFile(path.join(gitDir, 'commondir'), 'utf8')).trim()); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        return { key: path.resolve(common).toLowerCase(), dir: current };
      } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return null;
        const parent = path.dirname(current);
        return parent === current ? null : locate(parent);
      }
    })();
    cache.set(current, result);
    return result;
  };
  const found = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(32, dirs.length) }, async () => {
    while (next < dirs.length) {
      const dir = dirs[next++];
      let exists;
      try { exists = (await fs.stat(dir)).isDirectory(); } catch { exists = false; }
      const repo = exists ? await locate(dir) : null;
      if (repo) found.push({ ...repo, source: dir });
    }
  }));
  const unique = new Map();
  for (const entry of found) {
    if (!unique.has(entry.key)) unique.set(entry.key, { key: entry.key, dir: entry.dir, dirs: [] });
    unique.get(entry.key).dirs.push(entry.source);
  }
  return [...unique.values()].sort((a, b) => a.key.localeCompare(b.key));
}

const historyCache = new Map();
let matchingSlots = 0;
const matchingWaiters = [];
async function matchSlot(fn) {
  if (matchingSlots >= 4) await new Promise(resolve => matchingWaiters.push(resolve));
  else matchingSlots++;
  try { return await fn(); } finally { const next = matchingWaiters.shift(); if (next) next(); else matchingSlots--; }
}
export async function history(repo, tasks, page, { defer = false, refresh = false } = {}) {
  const candidates = tasks.filter(t => [t.repositoryPath, t.cwd, t.worktree?.path].some(dir => repo.dirs.includes(dir)) && t.startCommit && t.worktree?.branch && /^[0-9a-f]{40,64}$/i.test(t.startCommit));
  const key = JSON.stringify([repo.key, page, candidates.map(t => [t.id, t.title, t.startCommit, t.worktree.branch])]);
  let entry = defer && historyCache.get(key);
  if (entry && (refresh || (entry.expires < Date.now() && !entry.result?.matching))) { historyCache.delete(key); entry = null; }
  if (!entry) {
    entry = { expires: Date.now() + 120000, result: null };
    if (defer) {
      if (historyCache.size >= 20) historyCache.delete(historyCache.keys().next().value);
      historyCache.set(key, entry);
    }
    entry.ready = (async () => {
      const raw = await git(repo.dir, 'log', '--all', '--skip=' + page * 50, '--max-count=51', '--format=%H%x00%aI%x00%an%x00%s');
      const rows = raw ? raw.split('\n').map(line => {
        const [hash, date, author, subject] = line.split('\0');
        return { hash, date, author, subject, matches: [] };
      }) : [];
      entry.result = { commits: rows.slice(0, 50), more: rows.length > 50, matching: candidates.length > 0 };
      let next = 0;
      entry.done = Promise.all(Array.from({ length: Math.min(4, candidates.length) }, async () => {
        while (next < candidates.length) {
          const task = candidates[next++];
          try {
            const ref = 'refs/heads/' + task.worktree.branch;
            await matchSlot(async () => {
              await git(repo.dir, 'check-ref-format', ref);
              const hashes = await matchingHashes(repo.dir, task.startCommit + '..' + ref, new Set(entry.result.commits.map(row => row.hash)));
              for (const row of entry.result.commits) if (hashes.has(row.hash)) row.matches.push(task.title || task.id);
            });
          } catch {}
        }
      })).then(() => { entry.result.matching = false; entry.expires = Date.now() + 120000; });
    })().catch(e => { if (defer) historyCache.delete(key); throw e; });
  }
  await entry.ready;
  if (!defer) await entry.done;
  return entry.result;
}
