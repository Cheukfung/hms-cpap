import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const dir = new URL('./', import.meta.url);
const pages = new URL('./pages/', dir);
const entries = [[dir, 'core.en.json'], ...readdirSync(pages).filter(x => x.endsWith('.en.json')).map(x => [pages, x])] as [URL, string][];
function flatten(value: unknown, path = '', out: Record<string, string> = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) flatten(v, path ? `${path}.${k}` : k, out);
  } else {
    assert.equal(typeof value, 'string');
    out[path] = value as string;
  }
  return out;
}
const markers = (s: string) => [...s.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map(x => x[1]).sort();
test('Simplified Chinese has exactly the English keys and interpolation placeholders', () => {
  for (const [base, file] of entries) {
    const en = flatten(JSON.parse(readFileSync(new URL(file, base), 'utf8')));
    const zh = flatten(JSON.parse(readFileSync(new URL(file.replace('.en.json', '.zh-CN.json'), base), 'utf8')));
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), file);
    for (const [k, value] of Object.entries(en)) {
      assert.ok(zh[k].trim().length > 0 || value.trim().length === 0, `${file} ${k} empty`);
      assert.deepEqual(markers(zh[k]), markers(value), `${file} ${k} placeholders`);
      assert.ok(!zh[k].includes('HMSKEEP'), `${file} ${k} untranslated marker`);
    }
  }
});
