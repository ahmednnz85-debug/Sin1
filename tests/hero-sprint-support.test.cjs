'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const source = readFileSync(path.join(__dirname, '../sin-hero.js'), 'utf8');

test('sprint stance uses both authored floor proximity and stance pace, not a low swing heel', () => {
  assert.match(source, /const support = footMin\.map/);
  assert.match(source, /rows\[i\]\[y\] < lo \+ \.052 \/ hs/);
  assert.match(source, /close && Math\.abs\(rate - stanceSpeed\) < stanceSpeed \* \.15/);
  assert.match(source, /sprintContact \? G\.run\.support : null, S\.run\.time/);
});

test('sprint contact correction is horizontal, bounded, and isolated from turns and actions', () => {
  const correction = source.slice(source.indexOf('function sprintSupport('), source.indexOf('function setFlat('));
  assert.match(correction, /clock < b - \.007/);
  assert.match(correction, /Math\.abs\(h - base\) < \.055/);
  assert.match(correction, /Math\.min\(1, \.055 \/ Math\.max\(d, 1e-6\)\)/);
  assert.match(correction, /goal\[i\]\.x \+= [^;]+;\s*goal\[i\]\.z \+=/);
  assert.doesNotMatch(correction, /goal\[i\]\.y|pelvisOff|model\.position/);
  assert.match(correction, /goal\[i\]\.distanceTo\(v1\) > v1\.distanceTo\(v2\) \+ v2\.distanceTo\(v3\)/);
  assert.match(source, /ctx\.ik !== false && !!ctx\.ground && playerPace && wantsRun && loco\.run\s*&& loco\.w\.run > \.98 && loco\.runRate > \.97 && !action\.fading\.length && !combat\.react\s*&& Math\.abs\(wrapA\(desiredYaw - facing\)\) < \.12/);
});
