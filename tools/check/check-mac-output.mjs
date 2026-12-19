// Windows side again: opens what the Mac code wrote with the Windows code.
// Usage: node tools/check/check-mac-output.mjs <dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

globalThis.localStorage = { getItem: () => null, setItem() {} };
const web = new URL('../../web/', import.meta.url);
const { Store } = await import(new URL('store.js', web));
const { unlock } = await import(new URL('vault.js', web));

const dir = process.argv[2];
const read = (n) => JSON.parse(readFileSync(join(dir, n), 'utf8'));
const fail = (m) => { console.error('FAIL: ' + m); process.exit(1); };

const store = read('mac-store.json'), macDoc = read('mac-doc.json'), winDoc = read('windows-doc.json');
const s = new Store();
s.adopt(store);
if (s.tasks.length !== winDoc.tasks) fail(`the Mac store has ${s.tasks.length} tasks, expected ${winDoc.tasks}`);
if (s.documents.length !== 3) fail(`the Mac store has ${s.documents.length} documents, expected 3`);

const fromMac = s.document(macDoc.id);
if (!fromMac?.cipher) fail('the document locked on the Mac is missing or not locked');
if ((await unlock(macDoc.pin, fromMac.cipher, fromMac.id))?.text !== macDoc.text) fail('the Mac-locked document did not open with its PIN');
if (await unlock('0000', fromMac.cipher, fromMac.id)) fail('a wrong PIN opened the Mac-locked document');

const back = s.documents.find((d) => d.title === 'Bank');
if ((await unlock(winDoc.pin, back.cipher, back.id))?.text !== winDoc.text) fail('the Windows-locked document no longer opens after the Mac saved the store');
console.log('Windows side: the Mac-locked document opens with its PIN, and the Mac-saved store loads');
process.exit(0);
