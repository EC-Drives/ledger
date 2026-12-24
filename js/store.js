// Everything the app knows, kept on the phone and synced with the private repository when there is a connection.
import { STARTER } from './config.js';
import { client, NetError } from './github.js';
import { merge, monthOf } from './logic.js';
import { parseCapture } from './parse.js';

const DB = 'ec-ledger';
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
    tx.onerror = () => no(tx.error);
  });
};
const get = (k) => run('readonly', (s) => s.get(k));
const set = (k, v) => run('readwrite', (s) => s.put(v, k));

export const state = {
  key: '', records: [], captures: [], ref: STARTER, refSha: '', files: {}, dirty: [], since: '', lastSync: '', status: 'idle', problem: null,
};
const KEEP = ['key', 'records', 'captures', 'ref', 'refSha', 'files', 'dirty', 'since', 'lastSync'];
const listeners = new Set();
export const onChange = (f) => listeners.add(f);
const changed = () => listeners.forEach((f) => f());
const save = (...keys) => Promise.all(keys.map((k) => set(k, state[k])));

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

export async function setKey(key) {
  const k = key.trim();
  const isPrivate = await client(k, fetcher).check();
  if (!isPrivate) throw new NetError('other', 'The data store is not private, so the app will not use it.');
  state.key = k;
  state.problem = null;
  await save('key');
  await sync();
}

export async function forgetKey() {
  state.key = '';
  await save('key');
  changed();
}

let fetcher = (...a) => fetch(...a);
export const useFetcher = (f) => { fetcher = f; };

const fileFor = (r) => `phone/${monthOf(r.date)}.json`;

let running = null;
export function sync() {
  if (!state.key) return Promise.resolve(false);
  return (running ||= doSync().finally(() => { running = null; }));
}

async function doSync() {
  state.status = 'syncing';
  changed();
  const gh = client(state.key, fetcher);
  try {
    // 1. The private lists: payees, categories, bills, cards.
    for (const f of await gh.list('ref')) {
      if (f.path === 'ref/app.json' && f.sha !== state.refSha) {
        const got = await gh.read(f.path);
        state.ref = got.json;
        state.refSha = got.sha;
        await save('ref', 'refSha');
      }
    }
    // 2. Entries made on another device.
    const remote = await gh.list('phone');
    for (const f of remote) {
      if (state.files[f.path] === f.sha) continue;
      const got = await gh.read(f.path);
      state.records = merge(got.json.records, state.records);
      state.files = { ...state.files, [f.path]: got.sha };
    }
    await save('records', 'files');
    // 3. Send what is new here. If a file moved under us, read it again and retry.
    const sending = [...state.dirty];
    const sent = new Map(); // id -> the version that reached GitHub
    const paths = new Set(state.records.filter((r) => sending.includes(r.id)).map(fileFor));
    for (const path of paths) {
      for (let attempt = 1; ; attempt++) {
        const rows = state.records.filter((r) => fileFor(r) === path).sort((a, b) => (a.id < b.id ? -1 : 1));
        try {
          const sha = await gh.write(path, { v: 1, records: rows }, state.files[path], `Phone: ${path.slice(6, 13)}`);
          state.files = { ...state.files, [path]: sha };
          for (const r of rows) sent.set(r.id, r.updated);
          break;
        } catch (e) {
          if (e.kind !== 'conflict' || attempt >= 4) throw e;
          const got = await gh.read(path);
          state.records = merge(got ? got.json.records : [], state.records);
          state.files = { ...state.files, [path]: got ? got.sha : undefined };
        }
      }
    }
    // Anything edited while we were sending stays marked for the next round.
    const nowAt = new Map(state.records.map((r) => [r.id, r.updated]));
    state.dirty = state.dirty.filter((id) => nowAt.has(id) && sent.get(id) !== nowAt.get(id));
    await save('records', 'files', 'dirty');
    // 4. New captures from Apple Pay and the banks.
    const fresh = await gh.captures(state.since);
    if (fresh.length) {
      const by = new Map(state.captures.map((c) => [c.id, c]));
      for (const c of fresh) by.set(c.id, parseCapture(c));
      state.captures = [...by.values()];
      state.since = fresh.reduce((m, c) => (c.updated_at > m ? c.updated_at : m), state.since);
      await save('captures', 'since');
    }
    state.lastSync = new Date().toISOString();
    state.status = 'ok';
    state.problem = null;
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
  const gh = client(state.key, fetcher);
  return gh.addCapture('wallet\namount: RM1.00\nshop: Test from the app\ncard: Test');
}
