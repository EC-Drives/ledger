// Everything the app knows, kept on the phone. The app has no network code: data leaves only when the owner sends a file.
import { STARTER, VERSION } from './config.js';
import { merge, readFile, packet } from './logic.js';
import { readPayments } from './parse.js';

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

// dirty: ids changed since the last file was sent. Every file holds every entry, so a lost file costs nothing.
export const state = { records: [], captures: [], ref: STARTER, dirty: [], lastSent: '' };
const KEEP = Object.keys(state);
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
}

/** The file for the laptop. Call done() once it has been handed over; entries changed meanwhile stay marked as not sent. */
export function outgoing(now = new Date()) {
  const { name, text } = packet(state.records, VERSION, now);
  const sent = new Map(state.records.map((r) => [r.id, r.updated]));
  return {
    name, text,
    async done() {
      const at = new Map(state.records.map((r) => [r.id, r.updated]));
      state.dirty = state.dirty.filter((id) => sent.get(id) !== at.get(id));
      state.lastSent = now.toISOString();
      await save('dirty', 'lastSent');
      changed();
    },
  };
}

/** Takes in a file: the lists from the laptop, the payments saved by Shortcuts, or a copy of the entries. Says what it was. */
export async function takeIn(text) {
  const f = readFile(text);
  if (f.kind === 'lists') {
    state.ref = f.lists;
    await save('ref');
    changed();
    return { kind: 'lists', count: f.lists.payees.length };
  }
  if (f.kind === 'entries') {
    const had = new Map(state.records.map((r) => [r.id, r.updated]));
    state.records = merge(state.records, f.records);
    const fresh = state.records.filter((r) => had.get(r.id) !== r.updated).length;
    await save('records');
    changed();
    return { kind: 'entries', count: fresh };
  }
  const had = new Set(state.captures.map((c) => c.id));
  const fresh = readPayments(text).filter((c) => !had.has(c.id));
  if (!fresh.length && !/^===/m.test(text)) throw new Error('This file is not one the app knows.');
  state.captures = [...state.captures, ...fresh];
  await save('captures');
  changed();
  return { kind: 'payments', count: fresh.filter((c) => c.kind !== 'ignore').length };
}
