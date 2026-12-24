// Everything the app knows, kept on the phone and synced with the private repository when there is a connection.
// Nothing is sent until the phone has a recovery code, and everything sent is scrambled first (vault.js).
import { STARTER } from './config.js';
import { client, NetError } from './github.js';
import { merge, monthOf, trimCaptures } from './logic.js';
import { parseCapture } from './parse.js';
import { keyFrom, seal, unseal } from './vault.js';

let DB = 'ec-ledger';
export const useDatabase = (name) => { DB = name; }; // the tests keep away from real entries
let dbp;
const db = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
}));
const run = async (mode, f) => {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction('kv', mode);
    const q = f(tx.objectStore('kv'));
    tx.oncomplete = () => ok(q && q.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
};
const get = (k) => run('readonly', (s) => s.get(k));

// vault: the encryption key, which the browser will use but not reveal. access: the GitHub key, itself scrambled with vault.
export const state = {
  vault: null, access: null, records: [], captures: [], ref: STARTER, files: {}, dirty: [], lastSync: '', status: 'idle', problem: null,
};
const KEEP = ['vault', 'access', 'records', 'captures', 'ref', 'files', 'dirty', 'lastSync'];
const listeners = new Set();
export const onChange = (f) => listeners.add(f);
const changed = () => listeners.forEach((f) => f());
const save = (...keys) => run('readwrite', (s) => { for (const k of keys) s.put(state[k], k); }); // all of them or none
export const connected = () => Boolean(state.vault && state.access);

let fetcher = (...a) => fetch(...a);
export const useFetcher = (f) => { fetcher = f; };

export async function open() {
  for (const k of KEEP) {
    const v = await get(k);
    if (v !== undefined) state[k] = v;
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

export async function put(...recs) {
  const now = new Date().toISOString();
  const stamped = recs.map((r) => ({ ...r, created: r.created || now, updated: now }));
  state.records = merge(state.records, stamped);
  state.dirty = [...new Set([...state.dirty, ...stamped.map((r) => r.id)])];
  await save('records', 'dirty');
  changed();
  syncSoon();
}

// ------------------------------------------------------------------ connecting
const MARK = 'vault.json'; // proves a recovery code is the right one
const mustBePrivate = async (gh) => { if (!(await gh.check())) throw new NetError('other', 'The data store is not private, so nothing was sent'); };

/** Tries a GitHub key. True if the store already has a recovery code, false if it still needs one. */
export async function tryKey(access) {
  if (!/^github_pat_\w+$/.test(access)) throw new NetError('key', 'That is not the right kind of key. It should start with github_pat_');
  const gh = client(access, fetcher);
  await mustBePrivate(gh);
  return Boolean(await gh.read(MARK));
}

/** Checks the code against the store (or starts the store with it), then keeps both keys and sends everything. */
export async function connect(access, code) {
  const vault = await keyFrom(code);
  const gh = client(access, fetcher);
  await mustBePrivate(gh);
  const mark = await gh.read(MARK);
  if (mark) await unseal(vault, MARK, mark.json);
  else await gh.write(MARK, await seal(vault, MARK, { made: new Date().toISOString() }));
  Object.assign(state, { vault, access: await seal(vault, 'access', access), files: {}, dirty: state.records.map((r) => r.id), problem: null });
  await save('vault', 'access', 'files', 'dirty');
  return sync();
}

export async function disconnect() {
  Object.assign(state, { vault: null, access: null, files: {}, status: 'idle', problem: null });
  await save('vault', 'access', 'files');
  changed();
}

// ------------------------------------------------------------------ syncing
const LISTS = 'ref/app.json';
const NOTES = 'notes/all.json';
const fileFor = (r) => `phone/${monthOf(r.date)}.json`;
const union = (a, b) => [...new Map([...a, ...b].map((c) => [c.id, c])).values()];

let running = null;
export function sync() {
  if (!connected()) return Promise.resolve(false);
  return (running ||= doSync().finally(() => { running = null; }));
}

async function doSync() {
  const { vault } = state;
  state.status = 'syncing';
  changed();
  try {
    const gh = client(await unseal(vault, 'access', state.access), fetcher);
    await mustBePrivate(gh);
    const load = async (path) => { const got = await gh.read(path); return got && { value: await unseal(vault, path, got.json), sha: got.sha }; };
    const seen = (path, sha) => { state.files = { ...state.files, [path]: sha }; };
    /** Writes what make() returns. If the file moved under us, takes in the other version first and tries again. */
    const send = async (path, make, takeIn) => {
      for (let attempt = 1; ; attempt++) {
        const value = make();
        try { seen(path, await gh.write(path, await seal(vault, path, value), state.files[path])); return value; } catch (e) {
          if (e.kind !== 'conflict' || attempt >= 4) throw e;
          const got = await load(path);
          if (got) takeIn(got.value);
          seen(path, got ? got.sha : undefined);
        }
      }
    };
    const markDirty = (ids) => { state.dirty = [...new Set([...state.dirty, ...ids])]; };
    const takeEntries = (v) => { state.records = merge(v.records, state.records); };
    /** If the store lost an entry this phone has, or holds an older version of it, send it again. */
    const mend = (path, v) => {
      const there = new Map(v.records.map((r) => [r.id, r.updated]));
      markDirty(state.records.filter((r) => fileFor(r) === path && !(there.get(r.id) >= r.updated)).map((r) => r.id));
    };
    const takeNotes = (v) => { state.captures = trimCaptures(union(v.captures, state.captures), state.records); };

    // 1. What is new in the store: the lists from the laptop, and entries or card notes from another phone.
    for (const dir of ['ref', 'phone', 'notes']) {
      const files = await gh.list(dir);
      if (dir === 'phone') {
        const here = new Set(files.map((f) => f.path));
        for (const path of Object.keys(state.files).filter((p) => p.startsWith('phone/') && !here.has(p))) { seen(path, undefined); mend(path, { records: [] }); }
      }
      for (const f of files) {
        const known = f.path === LISTS || f.path === NOTES || /^phone\/\d{4}-\d{2}\.json$/.test(f.path);
        if (!known || state.files[f.path] === f.sha) continue;
        const got = await load(f.path);
        if (f.path === LISTS) state.ref = got.value; else if (f.path === NOTES) takeNotes(got.value); else { takeEntries(got.value); mend(f.path, got.value); }
        seen(f.path, got.sha);
      }
    }
    await save('ref', 'records', 'captures', 'files', 'dirty');

    // 2. Entries that are new here.
    const sent = new Map(); // id -> the version that reached GitHub
    const waiting = new Set(state.dirty);
    for (const path of new Set(state.records.filter((r) => waiting.has(r.id)).map(fileFor))) {
      const value = await send(path, () => ({ records: state.records.filter((r) => fileFor(r) === path).sort((a, b) => (a.id < b.id ? -1 : 1)) }), takeEntries);
      for (const r of value.records) sent.set(r.id, r.updated);
    }
    const nowAt = new Map(state.records.map((r) => [r.id, r.updated])); // anything edited while we were sending stays marked
    state.dirty = state.dirty.filter((id) => nowAt.has(id) && sent.get(id) !== nowAt.get(id));
    await save('records', 'files', 'dirty');

    // 3. Card notes arrive readable, because Shortcuts cannot scramble them. Store them scrambled, then delete the readable ones.
    const fresh = await gh.captures();
    if (fresh.length) {
      takeNotes({ captures: fresh.map(parseCapture) });
      await send(NOTES, () => ({ captures: state.captures }), takeNotes);
      await save('captures', 'files');
      changed();
      for (const c of fresh) await gh.dropCapture(c.number);
    }
    Object.assign(state, { lastSync: new Date().toISOString(), status: 'ok', problem: null });
    await save('lastSync');
    if (state.dirty.length) syncSoon();
    return true;
  } catch (e) {
    state.status = e.kind === 'offline' ? 'offline' : 'problem';
    state.problem = e.kind ? e : new NetError('other', String(e && e.message));
    return false;
  } finally {
    changed();
  }
}

let timer = 0;
export function syncSoon(ms = 1500) {
  clearTimeout(timer);
  timer = setTimeout(sync, ms);
}

export async function sendTest() {
  await client(await unseal(state.vault, 'access', state.access), fetcher).addCapture('wallet\namount: RM1.00\nshop: Test from the app\ncard: Test');
}
