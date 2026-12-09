'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { transfer, hopFoot } = require('../irkalla-boat.js');

for (const board of [true, false]) {
  const transferName = board ? 'boarding' : 'exit';
  const hop = transfer(0, board);
  const tForFlight = n => hop.push + (hop.catchAt - hop.push) * n;
  const leadAt = n => hopFoot(tForFlight(n), hop, true, !board);
  const trailAt = n => hopFoot(tForFlight(n), hop, false, !board);

  test(transferName + ' take-off rolls the planted trail toe before the foot lifts', () => {
    const front = leadAt(.1), rear = trailAt(0);
    assert.ok(front.lift > .30 && front.travel > .15);
    assert.equal(rear.travel, 0);
    assert.equal(rear.lift, 0);
    assert.ok(rear.pitch > .25 && rear.toePlant > .5);
    assert.ok(trailAt(.14).pitch > .4);
  });

  test(transferName + ' lead reaches while the trail tucks and catches on a separate rhythm', () => {
    const midLead = leadAt(.5), midTrail = trailAt(.5);
    assert.ok(midLead.travel - midTrail.travel > .35);
    assert.ok(midLead.pitch < -.18 && midTrail.pitch > .3);
    assert.ok(midLead.knee > .08);
    const lateLead = leadAt(.8), lateTrail = trailAt(.8);
    assert.ok(lateLead.travel > .95 && lateLead.lift < .07);
    assert.ok(lateTrail.lift - lateLead.lift > .36);
    assert.equal(leadAt(1).travel, 1);
    assert.equal(leadAt(1).lift, 0);
    assert.ok(trailAt(1).travel < .99 && trailAt(1).lift > .14);
    assert.ok(midTrail.end - midLead.end > .09);
  });

  test(transferName + ' role curves are bounded, continuous and both settle onto the support', () => {
    for (const lead of [true, false]) {
      let prev = null;
      for (let i = 0; i <= 1000; i++) {
        const f = hopFoot(i / 1000, hop, lead, !board);
        assert.ok(f.travel >= 0 && f.travel <= 1 && f.lift >= 0 && f.lift <= .54);
        if (prev) {
          assert.ok(f.travel >= prev.travel - 1e-10);
          assert.ok(Math.abs(f.lift - prev.lift) < .012);
          assert.ok(Math.abs(f.pitch - prev.pitch) < .036);
        }
        prev = f;
      }
      assert.equal(prev.travel, 1);
      assert.equal(prev.lift, 0);
      assert.ok(Math.abs(prev.pitch) < 1e-10);
      assert.equal(prev.toePlant, 0);
    }
  });
}
