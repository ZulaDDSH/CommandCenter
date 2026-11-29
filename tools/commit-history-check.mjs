import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { repositories, history } from '../lib/commit-history.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-history-'));
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
try {
  git('init');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  fs.writeFileSync(path.join(dir, 'file'), 'first');
  git('add', 'file'); git('commit', '-m', 'First');
  const startCommit = git('rev-parse', 'HEAD');
  git('checkout', '-b', 'cc/example');
  fs.writeFileSync(path.join(dir, 'file'), 'second');
  git('commit', '-am', 'Second');
  const tasks = [{ id: 'example', title: 'Example task', cwd: dir, startCommit, worktree: { path: dir, branch: 'cc/example' } }];
  const repos = await repositories(tasks);
  assert.equal(repos.length, 1);
  const result = await history(repos[0], tasks, 0);
  assert.deepEqual(result.commits.map(c => c.subject), ['Second', 'First']);
  assert.deepEqual(result.commits[0].matches, ['Example task']);
  assert.deepEqual(result.commits[1].matches, []);
  assert.equal(result.more, false);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
