'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const motion = require('../irkalla-boat.js');
const world = require('../irkalla-world.js');

function scenario(hz, clear = () => true) {
  const boat = { x: 0, z: 0, yaw: 0, speed: 0, distance: 0, maxSpeed: 0, sailing: false };
  const control = motion.controller(boat, world.BOAT, clear);
  const run = (seconds, fw = 0, st = 0, contact = true) => {
    for (let i = 0; i < Math.round(hz * seconds); i++) {
      control.tick(1 / hz, { fw, st });
      const { phase } = control.view();
      const wet = contact && control.state === 'row' && phase > .25 && phase < .62;
      const load = wet ? motion.ease((phase - .25) / .085) * (1 - motion.ease((phase - .53) / .09)) : 0;
      control.propel(1 / hz, { wet, load });
    }
  };
  control.enter('board');
  run(1.5, 1);
  assert.equal(control.state, 'sit');
  assert.equal(boat.distance, 0);
  run(1.2);
  assert.equal(control.state, 'idle');
  return { boat, control, run, crossings: () => control.stroke };
}

test('boat joystick scales the stroke and observes the dead zone', () => {
  const half = scenario(60), full = scenario(60);
  half.run(2, .08);
  assert.equal(half.boat.distance, 0);
  half.run(5, .5);
  full.run(5, 1);
  assert(full.boat.maxSpeed > half.boat.maxSpeed);
  assert(full.boat.distance > half.boat.distance * 1.8);
  assert(full.crossings() > 0);
  const speed = full.boat.speed, distance = full.boat.distance;
  full.run(2.5);
  assert.equal(full.control.state, 'idle');
  assert(full.boat.speed >= 0 && full.boat.speed < speed);
  assert(full.boat.distance > distance);
});

test('boat-relative input turns both ways and reverses without swapping forward', () => {
  const left = scenario(60), right = scenario(60), reverse = scenario(60);
  left.run(2, 0, -1);
  right.run(2, .7, .7);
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
  assert.equal(control.state, 'stand');
  run(.6);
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

test('a dry or stationary blade cannot propel the hull', () => {
  const { boat, control, run } = scenario(60);
  run(5, .9, .4, false);
  assert.equal(boat.distance, 0);
  assert.equal(boat.yaw, 0);
  assert.equal(control.stroke, 0);
  control.propel(1 / 60, { wet: true, load: 0 });
  assert.equal(boat.distance, 0);
  assert.equal(boat.yaw, 0);
  assert.equal(control.stroke, 1);
});

test('long crossings reach cruising speed and a fast hull still checks intermediate positions', () => {
  const long = scenario(60);
  long.run(23, 1);
  assert(long.boat.maxSpeed >= 13);
  assert(long.boat.distance > 180);
  const thin = scenario(60, (x, z) => !(z > .17 && z < .54));
  thin.boat.speed = world.BOAT.speed;
  thin.control.tick(.05, { fw: 1, st: 0 });
  thin.control.propel(.05, { wet: false, load: 0 });
  assert(thin.boat.z < .17, 'a full-speed step cannot cross a thin obstruction');
});

test('the boarding and exit root paths meet each landing with zero terminal speed', () => {
  for (const boarding of [true, false]) {
    const start = motion.transfer(0, boarding), end = motion.transfer(1, boarding);
    assert.deepEqual([start.cross, start.lift], [0, 0]);
    assert.deepEqual([end.cross, end.lift], [1, 0]);
    const {push: first, catchAt: last} = start;
    assert(motion.transfer(first + .0005, boarding).cross < 0.00001);
    assert(1 - motion.transfer(last - .0005, boarding).cross < 0.00001);
    assert(motion.transfer((first + last) / 2, boarding).lift > 0.35);
  }
});
