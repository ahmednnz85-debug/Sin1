'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {hullTransferPulse:p} = require('../irkalla-boat-runtime.js');
test('hull contact springs toward water, rebounds and returns to the original berth', () => {
  assert.equal(p(-1), 0);
  assert.equal(p(0), 0);
  assert.equal(p(1.65), 0);
  assert.ok(p(.105)>1 && p(.105)<1.08);
  assert.ok(p(.40)<-.24 && p(.40)>-.27);
  assert.ok(Math.abs(p(1.3))<.004);
  for(let i=0;i<1650;i++) assert.ok(Math.abs(p(i/1000))<1.08);
});
