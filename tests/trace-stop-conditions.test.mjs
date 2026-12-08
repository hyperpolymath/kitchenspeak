// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const compiler = join(root, 'src/compiler/_build/default/main.exe');
const scratch = mkdtempSync(join(tmpdir(), 'ksc-guards-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const milk = readFileSync(join(root, 'examples/v2/scald-milk.ks'), 'utf8');
const egg = readFileSync(join(root, 'examples/v2/poached-egg.ks'), 'utf8');

function variant(recipe, before, after) {
  assert.equal(recipe.split(before).length, 2, 'expected one source condition');
  return recipe.replace(before, after);
}

function lower(recipe, target = 'abstract') {
  const file = join(scratch, 'recipe.ks');
  writeFileSync(file, recipe);
  const [trace] = JSON.parse(execFileSync(compiler, ['lower', '--target', target, file], { encoding: 'utf8' }));
  assert.equal(trace.target, target);
  return trace.steps;
}

// A test consumer interprets only the emitted JSON, never the recipe text.
const compare = {
  '<': (a, b) => a < b, '<=': (a, b) => a <= b, '==': (a, b) => a === b,
  '>=': (a, b) => a >= b, '>': (a, b) => a > b,
};
function stops(step, sample) {
  const { source, operator, value } = step.until_predicate;
  assert.ok(Object.hasOwn(sample, source));
  return compare[operator](sample[source], value);
}

for (const target of ['abstract', 'matter', 'mqtt', 'ros2']) {
  test(target + ' distinguishes opposite milk guards', () => {
    const [rising] = lower(milk, target);
    const [falling] = lower(variant(milk, 'temp >= 68C', 'temp <= 68C'), target);
    assert.equal(rising.until, '~ temp >= 68C');
    assert.equal(falling.until, '~ temp <= 68C');
    for (const step of [rising, falling]) {
      assert.equal(step.until_predicate.kind, 'metric');
      assert.equal(step.until_predicate.unit, 'C');
      assert.equal(step.max_duration_s, 300);
      assert.equal(step.on_fail, 'ABORT');
    }
    const samples = [{ temp: 67 }, { temp: 68 }, { temp: 69 }];
    assert.deepEqual(samples.map(s => stops(rising, s)), [false, true, true]);
    assert.deepEqual(samples.map(s => stops(falling, s)), [true, true, false]);
  });
}

test('strict and equality guards distinguish the boundary', () => {
  for (const [op, expected] of [
    ['<', [true, false, false]], ['==', [false, true, false]], ['>', [false, false, true]],
  ]) {
    const [step] = lower(variant(milk, 'temp >= 68C', 'temp ' + op + ' 68.123456789C'));
    const values = [68.123456788, 68.123456789, 68.123456790];
    assert.deepEqual(values.map(temp => stops(step, { temp })), expected);
  }
});

test('echo predicates preserve observation, operator, value type and units', () => {
  const [, original] = lower(egg);
  assert.deepEqual(original.until_predicate, { kind: 'echo', source: 'white_set', operator: '==', value: true, unit: null });
  assert.equal(original.witness, '@white_set');
  const [, numeric] = lower(variant(egg, '@white_set == true', '@white_set > 2min'));
  assert.equal(numeric.until, '@white_set > 120s');
  assert.equal(numeric.until_predicate.unit, 's');
  assert.equal(stops(numeric, { white_set: 120 }), false);
  assert.equal(stops(numeric, { white_set: 121 }), true);
  const [, symbolic] = lower(variant(egg, '@white_set == true', '@white_set == SET'));
  assert.equal(stops(symbolic, { white_set: 'SET' }), true);
  assert.equal(symbolic.until_predicate.unit, null);
});
