'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const raw = readFileSync(path.join(__dirname, '../assets/irkalla/boat-motion.glb'));
const jsonSize = raw.readUInt32LE(12);
const json = JSON.parse(raw.toString('utf8', 20, 20 + jsonSize));
const bin = raw.subarray(28 + jsonSize);
const sha = data => createHash('sha256').update(data).digest('hex');

test('existing five Mixamo boat clips, rig and all original key data are unchanged', () => {
  const fingerprint = JSON.stringify([json.animations.slice(0, 5), json.accessors.slice(0, 350),
    json.bufferViews.slice(0, 350), json.nodes]);
  assert.equal(sha(fingerprint), '6138d5736c9466689cb334444ebbdf6ddba99457be2c83cdcd4ad0e4a0253edf');
  assert.equal(sha(bin.subarray(0, 493272)), 'a89dde49699ca1d977663acdcf9e822cc5557a6f986ffbfd05a789645bdefb31');
});

test('forward CMU steps animate Sîn bones without root, weapon or translation tracks', () => {
  assert.equal(raw.toString('ascii', 0, 4), 'glTF');
  assert.equal(raw.readUInt32LE(8), raw.length);
  assert.equal(json.buffers[0].byteLength, bin.length);
  const clips = json.animations.slice(5);
  assert.deepEqual(clips.map(clip => clip.name), ['BoatBoardForward', 'BoatExitForward']);
  for (const clip of clips) {
    assert.deepEqual(clip.extras.boatTransition, { lead: 'l', start: 0, end: 1 });
    assert.equal(clip.channels.length, 68);
    const bones = new Set();
    for (const channel of clip.channels) {
      const name = json.nodes[channel.target.node].name;
      assert.equal(channel.target.path, 'rotation');
      assert.notEqual(name, 'root');
      assert.notEqual(name, 'weapon_r');
      bones.add(name);
      const sample = clip.samplers[channel.sampler];
      const input = json.accessors[sample.input], output = json.accessors[sample.output];
      assert.equal(input.type, 'SCALAR');
      assert.equal(output.type, 'VEC4');
      assert.equal(output.count, input.count);
      assert.equal(input.min[0], 0);
      assert.ok(input.max[0] > 2 && input.max[0] < 3);
    }
    assert.equal(bones.size, clip.channels.length);
  }
});
