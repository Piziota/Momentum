// Windows side of the cross-platform check: writes a store the way the Windows
// app does, with one plain and one PIN-locked document, for the Mac code to open.
// Usage: node tools/check/make-fixtures.mjs <out-dir>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const web = new URL('../../web/', import.meta.url);
const { Store } = await import(new URL('store.js', web));
const { protect } = await import(new URL('vault.js', web));

const out = process.argv[2];
const s = new Store();
const work = s.addProject('Work');
const urgent = s.tagNamed('urgent');
s.add({ title: 'Send the report', projectID: work.id, tagIDs: [urgent.id], priority: 3,
        status: 'active', due: new Date().toISOString(),
        checkpoints: [{ id: crypto.randomUUID(), title: 'Draft it', done: true }] });
const topic = s.addTopic('Swift');
s.addResource(topic.id, 'https://swift.org', 'Swift.org');

const text = 'Locked on Windows — ünïcödé ✓\nAccount ending 0042';
const plainText = 'Milk\nEggs';
s.addDocument({ title: 'Shopping', body: plainText });
const doc = s.addDocument({ title: 'Bank' });
const { cipher } = await protect('4821', text, doc.id);
s.updateDocument(doc.id, { body: undefined, cipher }, true);
s.seeded = true;

writeFileSync(join(out, 'windows-store.json'), JSON.stringify(s.snapshot()));
writeFileSync(join(out, 'windows-doc.json'),
  JSON.stringify({ pin: '4821', text, plainText, tasks: s.tasks.length }));
console.log(`Windows side: wrote a store with ${s.tasks.length} tasks and ${s.documents.length} documents`);
process.exit(0);
