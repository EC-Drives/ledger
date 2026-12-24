// A stand-in for the parts of GitHub the app uses, so everything can be tried with invented data and no network.
export function fakeGitHub({ files = {} } = {}) {
  const store = new Map(Object.entries(files).map(([p, j]) => [p, { text: JSON.stringify(j), sha: `s${Math.random()}` }]));
  const list = [];
  let nextId = 1000;
  let nextNumber = 1;
  const state = { offline: false, isPrivate: true, calls: [], store, list };
  const enc = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  const dec = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
  const reply = (status, body, headers = {}) => Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status, headers }));
  const addNote = (description, at = new Date().toISOString(), title = String(Math.random())) => { const c = { id: nextId++, number: nextNumber++, title, description, created_at: at, updated_at: at }; list.push(c); return c; };
  function fetch(url, { method = 'GET', headers = {}, body } = {}) {
    if (state.offline) return Promise.reject(new TypeError('offline'));
    const u = new URL(url);
    state.calls.push(`${method} ${u.pathname}`);
    if (headers.Authorization !== 'Bearer github_pat_good') return reply(401, { message: 'Bad credentials' });
    const path = u.pathname.replace(/^\/repos\/[^/]+\/[^/]+/, '');
    const data = body ? JSON.parse(body) : null;
    if (path === '') return reply(200, { private: state.isPrivate });
    if (path.startsWith('/milestones')) {
      if (method === 'POST') return list.some((c) => c.title === data.title) ? reply(422, { message: 'Validation Failed' }) : reply(201, addNote(data.description, undefined, data.title));
      if (method === 'DELETE') { const i = list.findIndex((c) => path === `/milestones/${c.number}`); return i < 0 ? reply(404, { message: 'Not Found' }) : (list.splice(i, 1), reply(204)); }
      const page = Number(u.searchParams.get('page') || 1);
      return reply(200, list.slice((page - 1) * 100, page * 100));
    }
    const p = path.replace('/contents/', '');
    if (method === 'PUT') {
      const old = store.get(p);
      if (old ? old.sha !== data.sha : data.sha) return reply(409, { message: `${p} does not match` });
      const f = { text: dec(data.content), sha: `s${Math.random()}` };
      store.set(p, f);
      return reply(old ? 200 : 201, { content: { sha: f.sha } });
    }
    if (store.has(p)) return reply(200, { type: 'file', path: p, sha: store.get(p).sha, size: store.get(p).text.length, content: enc(store.get(p).text) });
    const inside = [...store].filter(([k]) => k.startsWith(`${p}/`)).map(([k, v]) => ({ type: 'file', path: k, sha: v.sha }));
    return inside.length ? reply(200, inside) : reply(404, { message: 'Not Found' });
  }
  return { fetch, addNote, state };
}
