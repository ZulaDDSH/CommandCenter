import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const exec = promisify(execFile);
async function git(cwd, ...args) {
  const r = await exec('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 << 20, windowsHide: true });
  return r.stdout.trim();
}

export async function repositories(tasks) {
  const dirs = [...new Set(tasks.flatMap(t => [t.repositoryPath, t.cwd, t.worktree?.path]).filter(Boolean))];
  const found = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, dirs.length) }, async () => {
    while (next < dirs.length) {
      const dir = dirs[next++];
      try {
        const common = await git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir');
        found.push({ dir, key: path.resolve(common).toLowerCase() });
      } catch {}
    }
  }));
  const unique = new Map();
  for (const entry of found) {
    if (!unique.has(entry.key)) unique.set(entry.key, { key: entry.key, dir: entry.dir, dirs: [] });
    unique.get(entry.key).dirs.push(entry.dir);
  }
  return [...unique.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export async function history(repo, tasks, page) {
  const raw = await git(repo.dir, 'log', '--all', '--skip=' + page * 50, '--max-count=51', '--format=%H%x00%aI%x00%an%x00%s');
  const rows = raw ? raw.split('\n').map(line => {
    const [hash, date, author, subject] = line.split('\0');
    return { hash, date, author, subject, matches: [] };
  }) : [];
  const candidates = tasks.filter(t => [t.repositoryPath, t.cwd, t.worktree?.path].some(dir => repo.dirs.includes(dir)) && t.startCommit && t.worktree?.branch && /^[0-9a-f]{40,64}$/i.test(t.startCommit));
  for (const task of candidates) {
    try {
      const hashes = new Set((await git(repo.dir, 'rev-list', task.startCommit + '..refs/heads/' + task.worktree.branch)).split('\n'));
      for (const row of rows) if (hashes.has(row.hash)) row.matches.push(task.title || task.id);
    } catch {}
  }
  return { commits: rows.slice(0, 50), more: rows.length > 50 };
}
