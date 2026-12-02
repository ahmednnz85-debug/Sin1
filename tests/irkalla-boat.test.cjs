'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const motion = require('../irkalla-boat.js');
const world = require('../irkalla-world.js');

function scenario(hz, clear = () => true) {
  let sprays = 0;
  const boat = { x: 0, z: 0, yaw: 0, speed: 0, distance: 0, maxSpeed: 0, sailing: false };
  const control = motion.controller(boat, world.BOAT, clear, () => { sprays++; });
  const run = (seconds, fw = 0, st = 0) => {
    for (let i = 0; i < Math.round(hz * seconds); i++) control.tick(1 / hz, { fw, st });
  };
  control.enter('board');
  run(1.5, 1);
  assert.equal(control.state, 'pickup');
  assert.equal(boat.distance, 0);
  run(.6);
  assert.equal(control.state, 'idle');
  return { boat, control, run, sprays: () => sprays };
}

test('boat joystick scales the stroke and observes the dead zone', () => {
  const half = scenario(60), full = scenario(60);
  half.run(2, .08);
  assert.equal(half.boat.distance, 0);
  half.run(5, .5);
  full.run(5, 1);
  assert(full.boat.speed > half.boat.speed);
  assert(full.boat.distance > 2 * half.boat.distance);
  assert(full.sprays() > 0);
  const speed = full.boat.speed, distance = full.boat.distance, sprays = full.sprays();
  full.run(1);
  assert.equal(full.control.state, 'idle');
  assert(full.boat.speed > 0 && full.boat.speed < speed);
  assert(full.boat.distance > distance);
  assert.equal(full.sprays(), sprays);
});

test('boat-relative input turns both ways and reverses without swapping forward', () => {
  const left = scenario(60), right = scenario(60), reverse = scenario(60);
  left.run(1.2, 0, -1);
  right.run(1.2, .7, .7);
  reverse.run(3, -1);
  assert(left.boat.yaw > .4);
  assert(right.boat.yaw < -.3 && right.boat.speed > 0);
  assert(reverse.boat.z < -1 && reverse.boat.speed < 0);
  assert(reverse.boat.speed >= -world.BOAT.reverse);
});

test('held thrust cannot pass the hull check, and docking stows the oar before exit', () => {
  const { boat, control, run } = scenario(60, (x, z) => z <= 1);
  run(5, 1);
  assert(boat.z <= 1 && boat.z >= .9);
  control.enter('dock'); run(1, 1, 1);
  assert.equal(control.state, 'dock');
  assert(boat.speed < .1);
  control.enter('stow'); run(.3);
  assert.equal(control.state, 'stow');
  run(.4);
  assert.equal(control.state, 'exit');
  assert(boat.sailing);
  control.reset();
  assert.equal(control.state, 'shore');
  assert.equal(boat.sailing, false);
});

test('30, 60 and 120 Hz integrate the same sustained diagonal stroke', () => {
  const runs = [30, 60, 120].map(scenarioHz => scenario(scenarioHz));
  for (const r of runs) r.run(5, .72, -.53);
  for (const r of runs.slice(1)) {
    assert(Math.abs(r.boat.distance - runs[0].boat.distance) < .36);
    assert(Math.abs(r.boat.yaw - runs[0].boat.yaw) < .08);
  }
});
