import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('event detail actions are grouped and edit stays first in grid', () => {
  const page=readFileSync(new URL('../app/page.js',import.meta.url),'utf8');
  const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
  assert.match(page,/className="sectionhead event-detail-actions"/);
  assert.match(page,/className="event-detail-action-buttons"/);
  assert.match(page,/className="event-detail-edit-button"/);
  assert.match(css,/\.event-detail-action-buttons\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/\.event-detail-edit-button\{grid-row:1;grid-column:1\/-1/);
  assert.match(css,/\.workspace\{grid-template-columns:minmax\(0,1fr\) minmax\(300px,360px\)\}/);
});
