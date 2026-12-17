import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAudio} from '../src/audio/audio-player.js';

test('audio validates resources, serializes playback and cancels active and queued sounds', async () => {
  const originalAudio = globalThis.Audio, originalChrome = globalThis.chrome;
  const played = [];
  class MockAudio {
    constructor(url) { this.url = url; this.paused = false; }
    play() { played.push(this); return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  globalThis.Audio = MockAudio;
  globalThis.chrome = {runtime: {getURL: path => `moz-extension://test/${path}`}};
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  try {
    assert.equal((await handleAudio({file: '../secret.wav'})).ok, false);
    assert.equal(played.length, 0);
    const first = handleAudio({file: 'message-starred.wav', volume: 5});
    const second = handleAudio({file: 'message-other.wav', volume: -1});
    await flush();
    assert.equal(played.length, 1);
    assert.equal(played[0].url, 'moz-extension://test/assets/sounds/message-starred.wav');
    assert.equal(played[0].volume, 1);
    played[0].onended();
    assert.deepEqual(await first, {ok: true});
    await flush();
    assert.equal(played.length, 2);
    assert.equal(played[1].volume, 0);
    const third = handleAudio({file: 'reminder-other.wav', volume: 0.7});
    assert.deepEqual(await handleAudio({stop: true}), {ok: true});
    assert.equal(played[1].paused, true);
    assert.deepEqual(await second, {ok: true, cancelled: true});
    assert.deepEqual(await third, {ok: true, cancelled: true});
    assert.equal(played.length, 2);
    const next = handleAudio({file: 'reminder-starred.wav', volume: 0.7});
    await flush();
    assert.equal(played.length, 3);
    played[2].onended();
    assert.deepEqual(await next, {ok: true});
  } finally {
    await handleAudio({stop: true});
    if (originalAudio === undefined) delete globalThis.Audio; else globalThis.Audio = originalAudio;
    if (originalChrome === undefined) delete globalThis.chrome; else globalThis.chrome = originalChrome;
  }
});
