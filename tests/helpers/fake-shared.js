// A stand-in for the container's api/models script (docker/api/models), in memory, for the unit
// and browser tests. The real script is exercised by tools/container-smoke.sh.
export function createFakeServer({ pin = '', profiles = null, models = {}, now = () => 1000, timeout = 120 } = {}) {
  const server = { profiles, models, locks: {}, calls: [], down: false, requests: 0 };
  // models: { profile: { stem: { name, ldr, thumb, rev } } }
  const reply = (status, data) => ({ status, ok: status >= 200 && status < 300, data });
  server.handle = (method, url, body, headers = {}) => {
    const u = new URL(url, 'http://x/');
    const op = u.searchParams.get('op');
    const profile = u.searchParams.get('profile');
    const stem = u.searchParams.get('stem');
    server.calls.push(`${method} ${op}${stem ? ` ${stem}` : ''}`);
    if (server.down) throw new TypeError('network down');
    const dir = server.models[profile] ?? {};
    const lock = server.locks[`${profile}/${stem}`];
    const busy = (owner) => lock && lock.owner !== owner && now() - lock.time <= timeout;
    const locked = () => reply(409, { error: 'locked', message: 'This model is being edited on another device.', label: lock.label, since: lock.time });
    if (op === 'profiles') {
      if (method === 'POST') {
        const old = server.profiles ?? [];
        const grownUp = old.some((o) => !body.profiles.some((n) => n.id === o.id))
          || body.profiles.some((n) => { const b = old.find((o) => o.id === n.id); return b ? b.kids && !n.kids : !n.kids; });
        if (pin && server.profiles && grownUp && headers['x-studbench-pin'] !== pin) return reply(403, { error: 'pin', message: 'That change needs the grown-ups\' PIN.' });
        server.profiles = body.profiles;
        return reply(200, { ok: true });
      }
      return reply(200, { profiles: server.profiles });
    }
    if (op === 'list') {
      return reply(200, { models: Object.entries(dir).map(([s, m]) => ({ stem: s, name: m.name, rev: m.rev, updated: 1, size: m.ldr.length })), timeout });
    }
    if (op === 'get') return dir[stem] ? reply(200, { name: dir[stem].name, ldr: dir[stem].ldr, thumb: dir[stem].thumb ?? null }) : reply(404, { error: 'missing' });
    if (op === 'put') {
      if (busy(body.owner)) return locked();
      if (Object.entries(dir).some(([s, m]) => (s === stem) !== (m.name === body.name) && (s === stem || m.name === body.name))) return reply(409, { error: 'taken', message: 'taken' });
      server.models[profile] ??= {};
      server.models[profile][stem] = { name: body.name, ldr: body.ldr, thumb: body.thumb, rev: (dir[stem]?.rev ?? 0) + 1 };
      return reply(200, { ok: true, rev: server.models[profile][stem].rev });
    }
    if (op === 'delete') {
      if (busy(body.owner)) return locked();
      delete dir[stem];
      return reply(200, { ok: true });
    }
    if (op === 'lock') {
      if (busy(body.owner)) return locked();
      server.locks[`${profile}/${stem}`] = { owner: body.owner, label: body.label, time: now() };
      return reply(200, { ok: true, timeout });
    }
    if (op === 'unlock') {
      if (lock?.owner === body.owner) delete server.locks[`${profile}/${stem}`];
      return reply(200, { ok: true });
    }
    return reply(400, { error: 'op' });
  };
  server.fetch = async (url, init = {}) => {
    const r = server.handle(init.method ?? 'GET', url, init.body ? JSON.parse(init.body) : undefined, Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])));
    return { status: r.status, ok: r.ok, json: async () => r.data };
  };
  return server;
}

/** Playwright: routes api/models of a page to the fake server. */
export async function routeFake(page, server) {
  await page.route('**/api/models**', (route) => {
    const req = route.request();
    try {
      const r = server.handle(req.method(), req.url(), req.postData() ? JSON.parse(req.postData()) : undefined, req.headers());
      return route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.data) });
    } catch {
      return route.abort();
    }
  });
}
