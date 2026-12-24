// Talks to the owner's private data repository on GitHub. Nothing else in the app uses the network.
import { API, OWNER, REPO, INBOX } from './config.js';

export class NetError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind; // 'offline' | 'key' | 'missing' | 'conflict' | 'busy' | 'other'
  }
}

const b64encode = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export function client(key, fetcher = (...a) => fetch(...a)) {
  const root = `${API}/repos/${OWNER}/${REPO}`;
  async function call(path, { method = 'GET', body, allow404 = false } = {}) {
    let res;
    try {
      res = await fetcher(path.startsWith('http') ? path : root + path, {
        method,
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new NetError('offline', 'No connection');
    }
    if (res.status === 404 && allow404) return null;
    if (res.ok) return { data: res.status === 204 ? null : await res.json(), link: res.headers.get('Link') || '' };
    const said = await res.json().then((j) => j.message, () => '');
    if (res.status === 401) throw new NetError('key', 'GitHub did not accept the key');
    if (res.status === 403 || res.status === 429) {
      if (/rate limit|abuse|secondary/i.test(said)) throw new NetError('busy', 'GitHub asked us to slow down');
      throw new NetError('key', 'The key is not allowed to do this');
    }
    if (res.status === 404) throw new NetError('missing', 'The data store was not found with this key');
    if (res.status === 409 || res.status === 422) throw new NetError('conflict', said || 'Changed by someone else');
    throw new NetError('other', said || `GitHub error ${res.status}`);
  }
  return {
    check: async () => (await call('')).data.private === true,
    async list(dir) {
      const r = await call(`/contents/${dir}`, { allow404: true });
      return r ? r.data.filter((f) => f.type === 'file').map((f) => ({ path: f.path, sha: f.sha })) : [];
    },
    async read(path) {
      const r = await call(`/contents/${path}`, { allow404: true });
      if (!r) return null;
      let text = r.data.content ? b64decode(r.data.content) : '';
      if (!text && r.data.size) text = b64decode((await call(`/git/blobs/${r.data.sha}`)).data.content);
      return { json: JSON.parse(text), sha: r.data.sha };
    },
    async write(path, json, sha, message) {
      const r = await call(`/contents/${path}`, { method: 'PUT', body: { message, content: b64encode(JSON.stringify(json, null, 1) + '\n'), ...(sha ? { sha } : {}) } });
      return r.data.content.sha;
    },
    async captures(since) {
      let url = `/issues/${INBOX}/comments?per_page=100${since ? `&since=${encodeURIComponent(since)}` : ''}`;
      const all = [];
      for (let n = 0; url && n < 30; n++) {
        const r = await call(url);
        all.push(...r.data.map((c) => ({ id: c.id, body: c.body, created_at: c.created_at, updated_at: c.updated_at })));
        url = (r.link.match(/<([^>]+)>;\s*rel="next"/) || [])[1];
      }
      return all;
    },
    addCapture: async (body) => (await call(`/issues/${INBOX}/comments`, { method: 'POST', body: { body } })).data.id,
  };
}
