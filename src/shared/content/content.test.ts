import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LESSONS, UNITS, validateCurriculum } from './index.ts';

test('curriculum validates', () => {
  assert.deepEqual(validateCurriculum(), []);
});

test('every unit has lessons and every lesson is short', () => {
  for (const u of UNITS) assert.ok(LESSONS.some((l) => l.unitId === u.id), u.id);
  for (const l of LESSONS) assert.ok(l.minutes <= 8, l.id);
});
