const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const palace = fs.readFileSync(path.join(__dirname, '..', 'palaceInterior.js'), 'utf8');

test('palace stage arrivals and the live game use the same camera solver', () => {
  const start = palace.indexOf('function followCamera(cam, hero, yaw, pitch, dist, dt, snap, cinematic)');
  const end = palace.indexOf('function constrainCamera(cam, hero)', start);
  const follow = palace.slice(start, end);
  assert.ok(start >= 0 && end > start, 'the authored arrival adapter exists');
  assert.match(follow, /SinCamera.create\(THREE, cam\)/);
  assert.match(follow, /director.follow\(\{ root, yaw, pitch, distance: dist, dt, snap, world: cameraCollision \}\)/);
  assert.match(palace, /ctx.commitCamera\?\.\(ctx.camera\)/);
});
