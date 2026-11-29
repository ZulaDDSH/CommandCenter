import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const names = ['freebuff', 'codex', 'cursor', 'opencode', 'claude', 'antigravity'];
const display = { freebuff: 'Freebuff', codex: 'Codex', cursor: 'Cursor', opencode: 'OpenCode', claude: 'Claude', antigravity: 'Antigravity' };
const providers = Object.fromEntries(names.map(name => [name, { name: display[name], what: `Use ${display[name]}`, installed: true, signedIn: true, site: '', docs: '' }]));
const config = { setupDone: true, providers: Object.fromEntries(names.map(name => [name, true])), maxParallel: { codex: 2, cursor: 1, opencode: 2, claude: 1, antigravity: 1 }, maxClis: 3, stuckAfterMin: 90, models: {}, projectDir: '', reportsDir: '/reports', runtimeDir: '' };
const setup = { config, providers, root: '/workspace', prereqs: { runtime: { ok: true, detail: '/runtime', registered: true }, node: { ok: true, detail: 'Node 22' }, git: { ok: true, detail: 'git' } }, hook: { installed: true }, tools: { register: true } };
const now = Date.now(), stamp = new Date(now).toISOString();
const task = { id: 'example-task', title: 'Director task with a readable title', status: 'cancelled', role: 'orchestrator', kind: 'code', provider: 'codex', ranOn: 'codex', model: 'example-model', cwd: '/workspace/git/example-task', createdAt: stamp, startedAt: stamp, endedAt: stamp, note: 'Stopped with its goal.' };
const runningTask = { ...task, id: 'running-task', title: 'Fix PR example/repo#12', status: 'running', role: 'worker', endedAt: null };
const session = { id: 'example-session', provider: 'codex', title: 'Example session', model: 'example-model', cwd: '/workspace/project', mtime: now, live: 'recent', liveWhy: 'Recent activity', archived: false };
const sessions = [session, { ...session, id: 'auto-done-0', title: 'Auto archived session', live: 'finished', archived: true, autoArchived: true, mtime: now - 60000 }, ...Array.from({ length: 26 }, (_, i) => ({ ...session, id: `finished-${i}`, title: `Finished session ${i}`, live: 'finished', mtime: now - i - 1000 }))];
const archivedFixture = new Set(), archiveRequests = [];
const pullRequest = { number: 12, title: 'A pull request with a descriptive title', url: 'https://example.com/pr/12', head: 'example-branch', headSha: '1234567', headShaFull: '123456789', evidence: { ci: 'passing', review: 'approved' }, ci: { state: 'passing', pass: 1, fail: 0, pending: 0 }, updatedAt: stamp };
let autoDispatch = { enabled: false, queueCount: 2, activeCount: 3, escalatedCount: 0, lastPollAt: stamp, lastError: null, queue: [], tracked: {} };
let orch = { orchestrator: { mode: 'orchestrated', provider: 'codex' }, team: [], workerModels: {}, efforts: { codex: ['low', 'high'] } };
let teamItems = [{ id: 'b1', kind: 'board', at: stamp, from: 'director', to: 'team', provider: 'director', taskId: 'running-task', text: 'Wave check-in sent to team.', sessionRef: { provider: 'codex', id: 'example-session' } }, { id: 'r1', kind: 'report', at: stamp, from: 'codex-running-task', to: 'director', provider: 'codex', taskId: 'running-task', title: 'Fix PR example/repo#12', status: 'running', text: 'Working on task.', sessionRef: { provider: 'codex', id: 'example-session' } }];
const initialTeamItems = teamItems.map(item => ({ ...item }));
let pendingRepoStatus = 'checking', delaySpawn = false, spawnResponded = false, spawnReceived = 0;
const reply = pathname => ({
  '/api': [], '/setup': setup, '/setup/folders': { repos: [] }, '/models': { codex: [{ id: 'example-model', name: 'Example Model' }] }, '/board': [{ from: 'director', text: 'Example board note', at: stamp }],
  '/tasks': { tasks: [task, runningTask], dispatcher: { lastTick: now } },
  '/disprovals': [{ id: 'finding-1', repo: 'example/repo', pr: 12, findingId: 'F1', prStatus: 'verified', prOpen: true, openFindings: 1, howDisproved: 'The code handles this case.', evidence: 'Verified in the example.', at: stamp }, { id: 'finding-pending', repo: 'G-A-R-D-E-N/GardenTools', pr: 13, findingId: 'F2', prStatus: pendingRepoStatus, prOpen: pendingRepoStatus === 'verified' ? true : undefined, openFindings: pendingRepoStatus === 'verified' ? 2 : undefined, howDisproved: 'Checking example.', at: stamp }],
  '/disprovals/pr-status': { 'G-A-R-D-E-N/GardenTools': pendingRepoStatus },
  '/director': { goals: [], needsYou: [], dispatcher: { lastTick: now }, config: {}, machines: null, github: { repo: 'example/repo', at: stamp, prs: [pullRequest] } },
  '/orch': orch, '/auto-dispatch': autoDispatch,
  '/budget': { providers: { freebuff: { enabled: true, hoursLeft: '12:00', models: [{ id: 'fb-example', name: 'Example Freebuff', workHoursLeft: 6 }] }, codex: { enabled: true, installed: true, running: 0, max: 2, windows: [{ minutes: 10080, usedPercent: 45, stale: false }] }, cursor: { enabled: true }, opencode: { enabled: true, windows: [{ name: 'rolling', usedPercent: 30 }] }, claude: { enabled: true, windows: [{ label: 'Weekly, Opus', usedPercent: 25 }] } } },
  '/sessions': sessions.map(s => ({ ...s, archived: Boolean(s.archived || archivedFixture.has(s.id)) })), '/session': { ...session, steps: [{ k: 'text', text: 'A long message. '.repeat(60) }, { k: 'tool', name: 'Read', input: 'example input', output: 'example output' }, { k: 'tool', name: 'Shell', input: 'example command', output: 'command output' }] },
  '/archive/sessions': [{ ...session, archived: true }], '/ext/list': { files: [], stash: { ok: true }, rows: [{ section: 'hooks', id: 'example-hook', rev: '1', on: true, name: 'Example hook', app: 'Codex', what: 'Runs before a tool starts.', source: 'Example settings', path: '/workspace/settings' }] },
  '/debug': [{ group: 'System', name: 'Example', ok: false, detail: 'Could not read /workspace/example-with-a-long-name/configuration.json', fix: 'Check the example configuration.' }],
  '/spawn-check': { clis: [{ pid: 1234, model: 'DeepSeek V4.1 Flash', minsLeft: 45, working: [], queued: [], pending: false }], max: 5, why: 'CLI pid 1234 is idle with 45m left.' },
  '/team-feed': { items: teamItems, counts: { total: teamItems.length, board: 1, tasks: 1 } },
}[pathname]);
const publicDir = path.resolve('viewer/public');
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/codegraph/overview') {
    const body = { project: '/workspace/project', nodes: [{ id: 'folder:src', name: 'src', path: 'src', kind: 'folder', symbols: 3, internal: 1 }, { id: 'file:app.js', name: 'app.js', path: 'app.js', kind: 'file', symbols: 1, internal: 0 }], links: [{ source: 'folder:src', target: 'file:app.js', kind: 'calls', count: 2 }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(body));
  }
  if (url.pathname === '/codegraph') {
    const center = { id: 'a', name: 'Caller', kind: 'method', file: 'caller.cs', line: 3 };
    const target = { id: 'b', name: 'Target', kind: 'method', file: 'target.cs', line: 9, calls: 2 };
    const body = url.searchParams.has('query') ? { project: '/workspace/project', results: [target, { ...target, id: 'evil', name: 'Unsafe line', line: '<img src=x>' }] }
      : { project: '/workspace/project', center: url.searchParams.get('id') === 'b' ? target : center, callers: [], callees: [target] };
    res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(body));
  }
  if (req.method === 'POST' && url.pathname === '/session/meta') {
    const id = url.searchParams.get('id');
    archiveRequests.push(id);
    res.writeHead(id === 'finished-0' ? 404 : 200, { 'Content-Type': 'application/json' });
    if (id !== 'finished-0') archivedFixture.add(id);
    return res.end(JSON.stringify(id === 'finished-0' ? { error: 'Session missing' } : { ok: true }));
  }
  if (req.method === 'POST' && (url.pathname === '/orch/config' || url.pathname === '/setup')) {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      if (url.pathname === '/orch/config') orch = { ...orch, ...body };
      else { if (body.providers) Object.assign(config.providers, body.providers); if (body.maxParallel) Object.assign(config.maxParallel, body.maxParallel); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(url.pathname === '/orch/config' ? orch : setup));
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/auto-dispatch') {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      autoDispatch = { ...autoDispatch, enabled: JSON.parse(raw).enabled === true };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(autoDispatch));
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/board') {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      teamItems = [{ id: `b-${teamItems.length + 1}`, kind: 'board', at: new Date().toISOString(), from: url.searchParams.get('from') || 'you', to: 'team', provider: 'director', taskId: null, text: raw.trim(), sessionRef: null }, ...teamItems];
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('posted');
    });
    return;
  }
  if (url.pathname === '/ai-guide') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('# Agent guide\nExample.'); }
  if (url.pathname === '/usage') {
    const p = url.searchParams.get('p');
    const body = p === 'route' ? { provider: 'codex', model: 'example-model', why: 'Available' } : p === 'fbmodels' ? { rows: [] } : { today: { left: '20:00', limit: 24 }, month: { left: 0, limit: 0 }, open: [], fetchedAt: now };
    res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(body));
  }
  if (url.pathname === '/spawn-check' && delaySpawn) {
    spawnReceived++;
    setTimeout(() => { spawnResponded = true; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(reply('/spawn-check'))); }, 4000);
    return;
  }
  const body = reply(url.pathname);
  if (body !== undefined) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(body)); }
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!/^[\w.-]+\.(html|js|css)$/.test(name)) { res.writeHead(404); return res.end(); }
  try { const data = fs.readFileSync(path.join(publicDir, name)); res.writeHead(200, { 'Content-Type': name.endsWith('.html') ? 'text/html' : name.endsWith('.css') ? 'text/css' : 'text/javascript' }); res.end(data); }
  catch { res.writeHead(404); res.end(); }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true });
  fs.mkdirSync('frontend-artifacts', { recursive: true });
  for (const width of [1440, 1024, 390]) {
    archivedFixture.clear();
    archiveRequests.length = 0;
    teamItems = initialTeamItems.map(item => ({ ...item }));
    pendingRepoStatus = 'checking';
    config.providers.codex = true;
    config.maxParallel.codex = 2;
    orch.orchestrator = { mode: 'orchestrated', provider: 'codex' };
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const pages = [['home', '#hm-root'], ['director', '#dr-root'], ['disprovals', '.dp-card[data-k="finding-1"]'], ['sessions', '.session-table-wrap'], ['graph', '.cg-page'], ['archive', '.archive'], ['ext', '.ext'], ['guide', '#pg-guide'], ['debug', '#pg-debug'], ['setup', '#pg-setup']];
    for (const [index, [tab, selector]] of pages.entries()) {
      if (index) await page.locator('#prov').evaluate(el => { el.scrollTop = el.scrollHeight; });
      if (tab === 'sessions') {
        await page.route('**/sessions', async route => { await new Promise(resolve => setTimeout(resolve, 1500)); await route.continue(); }, { times: 1 });
        delaySpawn = true; spawnResponded = false; spawnReceived = 0;
      }
      if (width <= 700) await page.locator('#mobile-nav').selectOption(tab);
      else await page.locator(`#tabs [data-t="${tab}"]`).click();
      if (tab === 'sessions') {
        await page.locator('[data-page-loading]').waitFor({ state: 'visible' });
        await page.getByRole('navigation', { name: 'Session providers' }).waitFor({ state: 'visible' });
        assert.equal(await page.locator('.disprovals-page').count(), 0);
      }
      await page.locator(selector).waitFor({ state: 'visible' });
      if (tab === 'sessions') {
        assert.ok(spawnReceived > 0, 'The optional spawn request was delayed');
        assert.equal(spawnResponded, false, 'Sessions should render before optional spawn details');
        delaySpawn = false;
      }
      if (tab === 'ext') await page.locator('.ext .xsec').first().waitFor({ state: 'visible' });
      if (tab === 'debug') await page.locator('#pg-dbody .pg-tbl').first().waitFor({ state: 'visible' });
      assert.equal(await page.locator('#prov').evaluate(el => el.scrollTop), 0, `${tab} should open at the top`);
      await page.screenshot({ path: `frontend-artifacts/${width}-${tab}.png` });
      const overflow = await page.locator('#prov').evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
      assert.ok(overflow.scroll <= overflow.width + 1, `${tab} overflows at ${width}px: ${JSON.stringify(overflow)}`);
      if (tab === 'disprovals') {
        await page.getByText('Checking PR status').waitFor({ state: 'visible' });
        assert.equal(await page.locator('[data-select="finding-pending"]').count(), 0);
        await page.locator('[data-select="finding-1"]').check();
        assert.match(await page.locator('#dp-send-selected').innerText(), /1/);
        await page.locator('#dp-clear').click();
        pendingRepoStatus = 'verified';
        await page.locator('[data-select="finding-pending"]').waitFor({ state: 'visible', timeout: 15000 });
      }
      if (tab === 'graph') {
        await page.locator('#cg-project').fill('/workspace/project');
        await page.locator('.cg-project-form button[type="submit"]').click();
        await page.locator('.cg-overview').waitFor({ state: 'visible' });
        assert.equal(await page.locator('.cg-item').count(), 2);
        await page.locator('[data-graph-id="folder:src"]').click();
        await page.getByText('src', { exact: true }).first().waitFor({ state: 'visible' });
        await page.locator('#cg-query').fill('Target');
        await page.locator('.cg-search button[type="submit"]').click();
        await page.locator('.cg-results [data-symbol="b"]').waitFor({ state: 'visible' });
        assert.equal(await page.locator('.cg-results img').count(), 0);
        assert.ok((await page.locator('.cg-results [data-symbol="evil"]').textContent()).includes('<img src=x>'));
        await page.locator('.cg-results [data-symbol="b"]').click();
        await page.locator('.cg-center [data-symbol="b"]').waitFor({ state: 'visible' });
      }
      if (tab === 'home') {
        assert.equal(await page.locator('.overview-metric').count(), 3);
        const activePr = page.locator('.overview-prs .active-pr');
        assert.equal(await activePr.count(), 1);
        assert.equal(await activePr.locator('a').getAttribute('href'), 'https://github.com/example/repo/pull/12');
        assert.ok((await activePr.textContent()).includes('Fix PR example/repo#12'));
        await page.getByRole('button', { name: /Open Director/ }).first().waitFor({ state: 'visible' });
        await page.getByText('Example session', { exact: true }).waitFor({ state: 'visible' });
        await page.getByRole('button', { name: /Example session/ }).focus();
        await page.keyboard.press('Enter');
        await page.locator('#view:not([hidden])').waitFor({ state: 'visible' });
        await page.locator('#vclose').click();
        await page.getByText('Session updates alone do not prove a process is running.').waitFor({ state: 'visible' });
        await page.getByText('Example board note').waitFor({ state: 'visible' });
        const trigger = page.getByRole('button', { name: 'Model usage' });
        const drawer = page.locator('#home-usage');
        await trigger.hover();
        assert.ok(await trigger.isVisible());
        assert.equal(await drawer.getAttribute('aria-hidden'), 'true');
        await trigger.click();
        await page.getByText('Example Freebuff').waitFor({ state: 'visible' });
        await page.getByText('6 h estimated').waitFor({ state: 'visible' });
        await page.screenshot({ path: `frontend-artifacts/${width}-home-usage.png` });
        assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
        const widthInfo = await drawer.evaluate(el => ({ width: el.getBoundingClientRect().width, viewport: innerWidth }));
        assert.ok(widthInfo.width <= widthInfo.viewport, 'Usage drawer must fit the viewport');
        await drawer.getByRole('button', { name: 'Codex' }).click();
        await drawer.getByText('55% left').waitFor({ state: 'visible' });
        await drawer.getByRole('button', { name: 'OpenCode' }).click();
        await drawer.getByText('70% left').waitFor({ state: 'visible' });
        await drawer.getByRole('button', { name: 'Claude' }).click();
        await drawer.getByText('Weekly, Opus').waitFor({ state: 'visible' });
        await drawer.getByText('75% left').waitFor({ state: 'visible' });
        await drawer.getByRole('button', { name: 'Cursor' }).click();
        await drawer.getByText('Remaining usage is unavailable. Check your Cursor account for its current limits.').waitFor({ state: 'visible' });
        await page.route('**/budget', route => route.fulfill({ status: 500, body: 'failed' }));
        await page.evaluate(() => PAGES.home(document.getElementById('prov')));
        await drawer.getByText('Could not load usage. Try again.').waitFor({ state: 'visible' });
        await page.unroute('**/budget');
        await drawer.getByRole('button', { name: 'Refresh' }).click();
        await drawer.getByText('Remaining usage is unavailable. Check your Cursor account for its current limits.').waitFor({ state: 'visible' });
        await page.keyboard.press('Escape');
        assert.equal(await drawer.getAttribute('aria-hidden'), 'true');
        assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
        assert.equal(await page.evaluate(() => document.activeElement.dataset.tk), 'usage-open');
      }
      if (tab === 'director') {
        const toggle = page.locator('[data-auto-dispatch-toggle]');
        const queue = page.locator('[data-auto-dispatch-queue]');
        await toggle.waitFor({ state: 'visible' });
        assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
        assert.equal((await queue.textContent()).trim(), 'Queue: 2');
        await Promise.all([page.waitForResponse(r => r.url().endsWith('/auto-dispatch') && r.request().method() === 'POST'), toggle.click()]);
        await page.locator('[data-auto-dispatch-toggle][aria-pressed="true"]').waitFor({ state: 'visible' });
        assert.equal((await toggle.textContent()).trim(), 'Auto-Dispatch: ON');
        for (const el of [toggle, queue]) {
          const box = await el.boundingBox();
          assert.ok(box.x >= 0 && box.x + box.width <= width, `Auto-dispatch control leaves the viewport at ${width}px: ${JSON.stringify(box)}`);
        }
        await page.screenshot({ path: `frontend-artifacts/${width}-director-auto-dispatch.png` });
        autoDispatch = { ...autoDispatch, enabled: false };
        if (await page.locator('[data-panel="models"]').getAttribute('aria-pressed') !== 'true') await page.locator('[data-panel="models"]').click();
        await page.locator('#dr-models option').first().waitFor({ state: 'attached' });
        await page.locator('#dr-model').focus();
        await page.locator('#dr-models-menu').waitFor({ state: 'visible' });
        await page.keyboard.press('ArrowDown');
        await Promise.all([page.waitForResponse(r => r.url().endsWith('/orch/config') && r.request().method() === 'POST'), page.keyboard.press('Enter')]);
        assert.equal(orch.orchestrator.model, 'example-model');
        await page.locator('[data-panel="advanced"]').click();
        const prs = page.locator('#dr-pr-table');
        await prs.waitFor({ state: 'visible' });
        assert.equal(await prs.getByText(pullRequest.title).count(), 1);
        await prs.screenshot({ path: `frontend-artifacts/${width}-pull-requests.png` });
        const settings = await page.locator('#prov').evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
        assert.ok(settings.scroll <= settings.width + 1, `Director settings overflow at ${width}px: ${JSON.stringify(settings)}`);
        await page.screenshot({ path: `frontend-artifacts/${width}-director-settings.png` });
        await page.locator('[data-panel="tasks"]').click();
        const table = page.getByRole('region', { name: 'Finished (newest first) tasks' });
        await table.waitFor({ state: 'visible' });
        assert.equal(await table.getByText(task.title).count(), 1, 'Finished task must appear in the task table');
        await table.screenshot({ path: `frontend-artifacts/${width}-tasks.png` });
        await page.screenshot({ path: `frontend-artifacts/${width}-director-tasks.png` });
        const sizes = await table.evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
        if (width === 390) assert.ok(sizes.scroll > sizes.width, 'Task table should scroll inside its panel at narrow widths');
        const panel = await page.locator('#prov').evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
        assert.ok(panel.scroll <= panel.width + 1, `Director tasks overflow the page at ${width}px: ${JSON.stringify(panel)}`);
        if (width === 390) {
          await page.locator('#prov').evaluate(el => { el.scrollTop = el.scrollHeight; });
          assert.ok(await page.locator('#prov').evaluate(el => el.scrollTop) > 0, 'Director fixture must scroll before testing navigation');
        }
      }
      if (tab === 'sessions') {
        assert.equal(await page.locator('.cc-count').innerText(), '27\nunarchived sessions');
        assert.match(await page.locator('.session-summary').innerText(), /26\s+done/);
        const tabsFit = await page.locator('.session-tabs').evaluate(el => [...el.children].every(button => button.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1));
        assert.ok(tabsFit, 'All provider tabs must fit inside their navigation');
        assert.equal(await page.getByText('Command Center tasks running now').count(), 0);
        await page.locator('.session-table-wrap').waitFor({ state: 'visible' });
        await page.locator('[data-session-provider="claude"]').click();
        await page.getByText('No active sessions match these filters.').waitFor({ state: 'visible' });
        assert.equal(await page.evaluate(() => document.activeElement.dataset.sessionProvider), 'claude');
        assert.equal(await page.locator('#session-state option[value="unknown"]').count(), 0);
        await page.locator('[data-session-provider="freebuff"]').click();
        await page.locator('.fb-usage-strip .fb-cli-chip').getByText(/45m left/).waitFor({ state: 'visible' });
        await page.locator('[data-session-provider="team"]').click();
        await page.locator('.team-view .team-preview').getByText('Wave check-in sent to team.').waitFor({ state: 'visible' });
        const teamInput = page.locator('#team-note');
        await teamInput.fill('Director reply check');
        await teamInput.press('Enter');
        await page.locator('.team-view .team-preview').getByText('Director reply check').waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.querySelector('#team-note')?.value === '');
        assert.equal(await page.locator('#team-note').inputValue(), '');
        await page.locator('.team-row summary').first().click();
        await page.locator('.team-row[open] .team-detail').waitFor({ state: 'visible' });
        await page.locator('[data-session-provider="all"]').click();
        assert.equal(await page.locator('.srow[data-id="auto-done-0"]').count(), 0);
        await page.locator('#session-search').fill('Auto archived session');
        await page.locator('[data-tog="1"]').click();
        await page.locator('.srow[data-id="auto-done-0"] [data-a="unarchive"]').waitFor({ state: 'visible' });
        await page.locator('[data-tog="1"]').click();
        await page.locator('#session-search').fill('');
        await page.locator('#session-state').selectOption('finished');
        assert.match(await page.locator('.sess-all .archive-pager span').innerText(), /27 matching · page 1 of 2/);
        await page.locator('.srow[data-id="finished-0"] .sst').getByText('done', { exact: true }).waitFor({ state: 'visible' });
        await page.locator('.srow[data-id="finished-0"] [data-session-select]').check();
        await page.locator('[data-session-page="next"]').click();
        assert.match(await page.locator('.sess-all .archive-pager span').innerText(), /page 2 of 2/);
        await page.locator('.srow[data-id="auto-done-0"] [data-a="unarchive"]').waitFor({ state: 'visible' });
        await page.locator('.srow[data-id="finished-25"] [data-session-select]').check();
        assert.match(await page.locator('[data-archive-selected]').innerText(), /2/);
        const dialogs = [];
        let alertAccepted;
        const archiveAlert = new Promise(resolve => { alertAccepted = resolve; });
        page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); if (d.type() === 'alert') alertAccepted(); });
        await page.locator('[data-archive-selected]').click();
        await page.waitForFunction(() => document.querySelector('[data-archive-selected]')?.textContent.includes('(1)'));
        await Promise.race([archiveAlert, new Promise((_, reject) => setTimeout(() => reject(new Error('Archive failure alert did not appear')), 10000).unref())]);
        assert.deepEqual([...archiveRequests].sort(), ['finished-0', 'finished-25']);
        assert.ok(archivedFixture.has('finished-25'));
        assert.ok(!archivedFixture.has('finished-0'));
        assert.ok(dialogs.some(x => x.includes('Session missing')));
        await page.locator('[data-clear-selection]').click();
        await page.locator('#session-state').selectOption('recent');
        await page.locator('#session-search').fill('no matching session');
        await page.getByText('No active sessions match these filters.').waitFor({ state: 'visible' });
        await page.locator('#session-search').fill('Example session');
        await page.locator('.session-open').first().click();
        await page.getByRole('dialog').waitFor({ state: 'visible' });
        assert.equal(await page.evaluate(() => document.activeElement.id), 'vclose');
        await page.getByRole('button', { name: 'Show more' }).waitFor({ state: 'visible' });
        await page.screenshot({ path: `frontend-artifacts/${width}-session-dialog.png` });
        await page.getByRole('button', { name: 'Show more' }).focus();
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'vfollow');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.evaluate(() => document.activeElement.dataset.expand), `${session.provider}:${session.id}:0`);
        await page.getByRole('button', { name: 'Show more' }).click();
        assert.equal(await page.locator('#vfeed .tool').count(), 0);
        await page.getByRole('button', { name: 'Tool calls (2)' }).click();
        assert.equal(await page.locator('#vfeed .tool').count(), 2);
        assert.equal(await page.locator('#vfeed .tool[open]').count(), 0);
        await page.locator('#vfeed .tool summary').first().click();
        await page.getByText('example output').waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Chat', exact: true }).click();
        assert.equal(await page.locator('#vfeed .tool').count(), 0);
        await page.keyboard.press('Escape');
        assert.equal(await page.getByRole('dialog').isVisible(), false);
        await page.locator('.session-open').first().click();
        await page.getByRole('button', { name: 'Tool calls (2)' }).click();
        assert.equal(await page.locator('#vfeed .tool[open]').count(), 0);
        await page.keyboard.press('Escape');
      }
      if (tab === 'archive') {
        await page.locator('.asearch').fill('no matching archive');
        await page.getByText('Nothing matches your search.').waitFor({ state: 'visible' });
        await page.locator('.asearch').fill('Example session');
        await page.locator('.arow summary').first().click();
        await page.locator('.arow .aopen').first().waitFor({ state: 'visible' });
      }
      if (tab === 'ext') {
        await page.locator('#xq').fill('no matching hook');
        await page.getByText('Nothing matches your search.').first().waitFor({ state: 'visible' });
      }
      if (tab === 'guide') {
        await page.locator('[data-go="pg-s-tabs"]').click();
        assert.equal(await page.locator('#pg-s-tabs').evaluate(el => el.open), true);
      }
      if (tab === 'setup') {
        await page.getByLabel('Project folder').waitFor({ state: 'visible' });
        await page.getByText('Project & limits').click();
        await page.screenshot({ path: `frontend-artifacts/${width}-setup-project.png` });
        const modelLimit = page.getByLabel('Codex tasks per model');
        await Promise.all([page.waitForResponse(r => r.url().endsWith('/setup') && r.request().method() === 'POST'), modelLimit.selectOption('10')]);
        assert.equal(config.maxParallel.codex, 10);
        const codex = page.getByLabel('Codex', { exact: true });
        await Promise.all([page.waitForResponse(r => r.url().endsWith('/setup') && r.request().method() === 'POST'), codex.locator('..').click()]);
        await page.waitForFunction(() => document.querySelector('#pg-saved')?.textContent.includes('Saved'));
        assert.equal(config.providers.codex, false);
        assert.equal(await page.getByLabel('Codex', { exact: true }).isChecked(), false);
      }
    }
    assert.deepEqual(errors, [], `Page errors at ${width}px`);
    await page.close();
  }
} finally {
  if (browser) await browser.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
