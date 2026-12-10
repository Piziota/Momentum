// Runs the JS parser over the same cases as tools/parity.swift and compares.
// Usage: node tools/parser-parity.mjs <cases.txt> <swift-output.json>
import { readFileSync } from 'node:fs';
import { parseCapture } from '../web/parser.js';

const cases = readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
const swift = JSON.parse(readFileSync(process.argv[3], 'utf8'));

// Swift's ISO8601DateFormatter prints UTC with no fractional seconds.
const iso = (d) => d ? new Date(d.getTime() - d.getMilliseconds())
  .toISOString().replace(/\.\d{3}Z$/, 'Z') : '';

let bad = 0;
for (const [i, c] of cases.entries()) {
  const p = parseCapture(c);
  const mine = {
    title: p.title,
    due: iso(p.due),
    tags: p.tagNames.join(','),
    project: p.projectQuery ?? '',
    priority: String(p.priority),
    estimate: p.estimateHours === null ? '' : p.estimateHours.toFixed(4),
  };
  const theirs = swift[i];
  const keys = Object.keys(mine).filter((k) => mine[k] !== theirs[k]);
  if (keys.length) {
    bad++;
    console.log(`MISMATCH: ${c}`);
    for (const k of keys) console.log(`   ${k}: swift=${JSON.stringify(theirs[k])} js=${JSON.stringify(mine[k])}`);
  }
}
console.log(bad === 0
  ? `All ${cases.length} cases agree between the Swift and JavaScript parsers.`
  : `${bad} of ${cases.length} cases differ.`);
process.exit(bad === 0 ? 0 : 1);
