export function createDisprovalStatus(load, { now = Date.now, schedule = setImmediate } = {}) {
  const cache = new Map();
  return repo => {
    let entry = cache.get(repo);
    if (!entry) { entry = { at: 0, map: null, pending: false, failedAt: 0 }; cache.set(repo, entry); }
    const fresh = entry.map && now() - entry.at < 60000;
    if (!fresh && !entry.pending && (!entry.failedAt || now() - entry.failedAt >= 15000)) {
      entry.pending = true;
      schedule(async () => {
        try {
          const data = await load(repo);
          if (!Array.isArray(data?.pull_requests)) throw new Error('PR list unavailable');
          entry.map = new Map(data.pull_requests.map(p => {
            const raw = p.open_findings;
            const count = typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw)) ? Number(raw) : NaN;
            return [Number(p.number), { openFindings: Number.isSafeInteger(count) && count >= 0 ? count : null, prDraft: Boolean(p.draft) }];
          }));
          entry.at = now(); entry.failedAt = 0;
        } catch { entry.failedAt = now(); }
        finally { entry.pending = false; }
      });
    }
    return fresh ? { status: 'verified', map: entry.map } : { status: entry.pending ? 'checking' : 'unavailable', map: null };
  };
}

export function disprovalPostProblem(number, status, allowUnverified = false) {
  if (status.status === 'checking') return 'PR status is still being checked. Try again shortly.';
  if (status.status !== 'verified') return allowUnverified ? '' : 'PR status is unavailable. Confirm the individual send first.';
  const pr = status.map.get(Number(number));
  if (!pr) return 'The pull request is closed or unavailable.';
  if (pr.openFindings == null) return allowUnverified ? '' : 'PR status is unavailable. Confirm the individual send first.';
  if (pr.openFindings === 0) return 'The pull request has no open findings.';
  return '';
}
