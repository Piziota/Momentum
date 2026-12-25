// The data layer. Reads and writes exactly the Snapshot shape the Mac app
// writes, so a store.json from either side loads in the other.

import { loadStore, saveStore, setAsideStore } from './platform.js';

const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    }).toUpperCase());

// The Mac app's four categories, in its order. It cannot open a store with any other.
export const KINDS = ['project', 'learning', 'event', 'task'];
export const STATUSES = ['backlog', 'active', 'waiting', 'done'];
export const PRIORITIES = ['none', 'low', 'medium', 'high'];

const PALETTE = ['#6C7BFF', '#A86BFF', '#4DA3FF', '#2DD4BF', '#35D08A',
                 '#FFB020', '#FF5C5C', '#FF6BAE'];

export const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const dayOffset = (d) => Math.round((startOfDay(d) - startOfDay(new Date())) / 86400000);

export class Store {
  constructor() {
    this.projects = [];
    this.tasks = [];
    this.tags = [];
    this.documents = [];
    this.seeded = false;
    this.listeners = [];
  }

  onChange(fn) { this.listeners.push(fn); }
  touch() { this.save(); this.listeners.forEach((f) => f()); }

  // ---- persistence -------------------------------------------------------

  async load() {
    const raw = await loadStore();
    if (!raw) return false;
    try { this.adopt(JSON.parse(raw)); return true; }
    catch (e) {
      // Same guard as the Mac app: keep the unreadable copy instead of letting
      // an empty app be written straight over it.
      const kept = await setAsideStore(raw);
      console.error('Store would not parse; kept a copy at ' + kept, e);
      this.loadFailed = kept ?? true;
      return false;
    }
  }

  /** Saves are coalesced: typing a title should not write the file per keystroke. */
  save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      saveStore(JSON.stringify(this.snapshot()))
        .catch((e) => console.error('Could not save', e));
    }, 250);
  }

  adopt(snap) {
    this.projects = snap.projects ?? [];
    this.tasks = (snap.tasks ?? []).map((t) => ({
      checkpoints: [], pages: [], dependsOn: [], tagIDs: [], values: {},
      notes: '', priority: 0, status: 'backlog',
      // Tasks from before categories existed: the Mac app reads them the same way.
      kind: t.start || t.checkpoints?.length ? 'project' : 'task', ...t,
    }));
    this.tags = snap.tags ?? [];
    this.documents = snap.documents ?? [];
    this.seeded = snap.seeded ?? false;
  }

  snapshot() {
    return { version: 1, projects: this.projects, tasks: this.tasks,
             tags: this.tags, documents: this.documents, seeded: this.seeded };
  }

  /** The exact bytes the Mac app writes, so this doubles as a backup. */
  exportJSON() { return JSON.stringify(this.snapshot(), null, 2); }

  importJSON(text) {
    const snap = JSON.parse(text);
    if (!Array.isArray(snap.tasks)) throw new Error('Not a Momentum store — no tasks array.');
    this.adopt(snap);
    this.touch();
    return this.tasks.length;
  }

  // ---- derived -----------------------------------------------------------

  project(id) { return this.projects.find((p) => p.id === id); }
  tag(id) { return this.tags.find((t) => t.id === id); }
  projectName(id) { return this.project(id)?.name ?? ''; }

  isDone(t) { return t.status === 'done'; }
  due(t) { return t.due ? new Date(t.due) : null; }
  isOverdue(t) { const d = this.due(t); return !!d && !this.isDone(t) && d < new Date(); }
  dueDayOffset(t) { const d = this.due(t); return d ? dayOffset(d) : null; }

  get openTasks() { return this.tasks.filter((t) => !this.isDone(t)); }
  get overdue() {
    return this.openTasks.filter((t) => this.isOverdue(t))
      .sort((a, b) => this.due(a) - this.due(b));
  }
  /** Due later today. Something due at 11:00 when it is 14:00 is overdue, not
   *  "due today" — counting it in both listed the same row twice. */
  get dueToday() {
    return this.openTasks.filter((t) => !this.isOverdue(t) && this.dueDayOffset(t) === 0)
      .sort((a, b) => this.due(a) - this.due(b));
  }
  get upcoming() {
    return this.openTasks.filter((t) => { const o = this.dueDayOffset(t); return o !== null && o > 0; })
      .sort((a, b) => this.due(a) - this.due(b));
  }
  get learningTopics() {
    return this.tasks.filter((t) => t.kind === 'learning')
      .sort((a, b) => this.unread(b) - this.unread(a));
  }
  links(t) { return t.resources ?? []; }
  unread(t) { return this.links(t).filter((r) => !r.done).length; }
  get totalLinks() { return this.tasks.reduce((n, t) => n + this.links(t).length, 0); }
  get unreadLinks() { return this.tasks.reduce((n, t) => n + this.unread(t), 0); }

  // ---- tasks -------------------------------------------------------------

  add(fields) {
    const t = {
      id: uuid(), title: 'Untitled', kind: 'task', status: 'backlog', priority: 0,
      notes: '', checkpoints: [], pages: [], dependsOn: [], tagIDs: [], values: {},
      createdAt: new Date().toISOString(), ...fields,
    };
    this.tasks.unshift(t);
    this.touch();
    return t;
  }

  update(id, fields) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    Object.assign(t, fields);
    this.touch();
  }

  /** Waiting on a task that is not done yet. */
  isBlocked(t) { return (t.dependsOn ?? []).some((id) => { const d = this.tasks.find((x) => x.id === id); return d && !this.isDone(d); }); }

  /** Share of checkpoints done, or 0 / 1 for a task without any. */
  progress(t) {
    const cps = t.checkpoints ?? [];
    return cps.length ? cps.filter((c) => c.done).length / cps.length : (this.isDone(t) ? 1 : 0);
  }

  /** Where the timeline draws a task, the same as the Mac app's span: always something. */
  span(t) {
    const s = t.start ? new Date(t.start) : null, d = this.due(t);
    if (s && d) return s < d ? { start: s, end: d } : { start: d, end: s };
    if (d) return { start: startOfDay(d), end: d };
    const from = s ?? startOfDay(new Date());
    return { start: from, end: new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1, from.getHours(), from.getMinutes()) };
  }

  /** Anything due that day, or with a checkpoint due that day. */
  tasksOn(day) {
    const key = day.toDateString();
    const on = (iso) => !!iso && new Date(iso).toDateString() === key;
    return this.tasks.filter((t) => on(t.due) || (t.checkpoints ?? []).some((c) => on(c.due)))
      .sort((a, b) => (this.due(a) ?? Infinity) - (this.due(b) ?? Infinity));
  }

  /** Moves the date, keeps the time of day, and carries a start date along with it. */
  moveTo(id, day) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    const old = this.due(t);
    const due = new Date(day);
    due.setHours(old?.getHours() ?? 18, old?.getMinutes() ?? 0, 0, 0);
    if (t.start && old) {
      const s = new Date(t.start);
      // Same clock time on both, so rounding only absorbs a daylight-saving hour.
      s.setDate(s.getDate() + Math.round((due - old) / 864e5));
      t.start = s.toISOString();
    }
    t.due = due.toISOString();
    this.touch();
  }

  remove(id) {
    this.tasks = this.tasks.filter((t) => t.id !== id);
    this.tasks.forEach((t) => { t.dependsOn = (t.dependsOn ?? []).filter((d) => d !== id); });
    this.touch();
  }

  toggleDone(id) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    const done = this.isDone(t);
    t.status = done ? 'active' : 'done';
    t.completedAt = done ? undefined : new Date().toISOString();
    this.touch();
  }

  addCheckpoint(id, title) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t || !title.trim()) return;
    t.checkpoints.push({ id: uuid(), title: title.trim(), done: false });
    this.touch();
  }

  toggleCheckpoint(id, cpID) {
    const c = this.tasks.find((x) => x.id === id)?.checkpoints.find((c) => c.id === cpID);
    if (!c) return;
    c.done = !c.done;
    c.completedAt = c.done ? new Date().toISOString() : undefined;
    this.touch();
  }

  removeCheckpoint(id, cpID) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    t.checkpoints = t.checkpoints.filter((c) => c.id !== cpID);
    this.touch();
  }

  // ---- projects and tags -------------------------------------------------

  addProject(name) {
    const p = { id: uuid(), name: name.trim(), icon: 'folder',
                colorHex: PALETTE[this.projects.length % PALETTE.length],
                archived: false, fields: [] };
    this.projects.push(p);
    this.touch();
    return p;
  }

  /** "#deep work", "Deep Work" and "deep work" all land on the one tag. */
  tagNamed(name) {
    const clean = name.trim().replace(/^#/, '');
    const found = this.tags.find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (found) return found;
    const t = { id: uuid(), name: clean, colorHex: PALETTE[this.tags.length % PALETTE.length] };
    this.tags.push(t);
    this.touch();
    return t;
  }

  // ---- documents ---------------------------------------------------------
  // { id, title, createdAt, updatedAt } plus either body (plain text) or
  // cipher (see vault.js) when it is PIN-protected. The title stays readable.

  document(id) { return this.documents.find((d) => d.id === id); }
  get documentsByDate() {
    return [...this.documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  addDocument(fields) {
    const now = new Date().toISOString();
    const d = { id: uuid(), title: '', body: '', createdAt: now, updatedAt: now, ...fields };
    this.documents.unshift(d);
    this.touch();
    return d;
  }

  /** A field set to undefined is removed. quiet saves without redrawing, for typing. */
  updateDocument(id, fields, quiet = false) {
    const d = this.document(id);
    if (!d) return;
    for (const [k, v] of Object.entries(fields)) { if (v === undefined) delete d[k]; else d[k] = v; }
    if (quiet) this.save(); else this.touch();
  }

  removeDocument(id) {
    this.documents = this.documents.filter((d) => d.id !== id);
    this.touch();
  }

  // ---- learning ----------------------------------------------------------

  addTopic(title) {
    return this.add({ title: title.trim(), kind: 'learning', status: 'active', resources: [] });
  }

  addResource(id, url, title) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    t.resources = [{ id: uuid(), url, title, note: '', done: false,
                     addedAt: new Date().toISOString() }, ...(t.resources ?? [])];
    this.touch();
  }

  toggleResource(id, rID) {
    const r = this.tasks.find((x) => x.id === id)?.resources?.find((r) => r.id === rID);
    if (!r) return;
    r.done = !r.done;
    this.touch();
  }

  updateResource(id, rID, fields) {
    const r = this.tasks.find((x) => x.id === id)?.resources?.find((r) => r.id === rID);
    if (!r) return;
    Object.assign(r, fields);
    this.touch();
  }

  removeResource(id, rID) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    t.resources = (t.resources ?? []).filter((r) => r.id !== rID);
    this.touch();
  }

  // ---- search ------------------------------------------------------------

  search(q) {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return this.tasks.filter((t) =>
      t.title.toLowerCase().includes(s) ||
      (t.notes ?? '').toLowerCase().includes(s) ||
      this.projectName(t.projectID).toLowerCase().includes(s) ||
      (t.checkpoints ?? []).some((c) => c.title.toLowerCase().includes(s)) ||
      this.links(t).some((r) => (r.title + ' ' + r.url).toLowerCase().includes(s)));
  }
}

export function resourceDisplayTitle(r) {
  const t = (r.title ?? '').trim();
  if (t) return t;
  if (!r.url) return 'Untitled';
  try {
    const u = new URL(r.url.includes('://') ? r.url : 'https://' + r.url);
    const last = u.pathname.split('/').filter(Boolean).pop();
    return last ? resourceHost(r) + ' · ' + last : resourceHost(r);
  } catch { return r.url; }
}

export function resourceHost(r) {
  if (!r.url) return '';
  try {
    return new URL(r.url.includes('://') ? r.url : 'https://' + r.url)
      .hostname.replace(/^www\./, '');
  } catch { return ''; }
}

export const resourceHasLink = (r) => !!(r.url ?? '').trim();
export const resourceURL = (r) => {
  const t = (r.url ?? '').trim();
  if (!t) return '';
  return t.includes('://') ? t : 'https://' + t;
};
