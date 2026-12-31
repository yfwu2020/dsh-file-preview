import {test} from 'node:test'
import assert from 'node:assert/strict'
import {liquidEngine} from '../src/mark-liquid.js'
import {all, pref, draw, pool, title} from '../src/mark-effect-prefs.js'

test('random skips the last effect, favorites never leak, fixed always returns the pinned effect', () => {
  assert.equal(all.length, 12)
  assert.equal(pref.mode, 2)
  assert.equal(title(draw()), '液滴 · 星沫')
  pref.mode = 0
  assert.deepEqual(pool(), all)
  for (const i of all) assert.notEqual(draw(i), i)
  pref.mode = 1
  assert.equal(draw(), null)
  pref.fav = [0, 11]
  assert.equal(draw(0), 11)
  assert.equal(draw(11), 0)
  pref.fav = [0]
  assert.equal(draw(0), 0)
  pref.mode = 2
  for (const i of all) {
    pref.pin = i
    assert.equal(draw(i), i)
  }
})

test('all twelve effects meet their idle pose at press and end at the brush or empty space', (t) => {
  const ctx = {createImageData: (w, h) => ({data: new Uint8ClampedArray(w * h * 4)})}
  globalThis.document = {createElement: () => ({getContext: () => ctx})}
  t.after(() => {
    delete globalThis.document
  })
  const e = liquidEngine({width: 4, color: '#fa432c'})
  assert.equal(e.breathMS, 3500)
  for (const i of all) {
    for (const out of [false, true]) {
      for (const t of [0, 83, 875, 1750, 2625, 3500]) {
        const pose = e.idle(i, t, true, out),
          hit = (ms) => e.hit(i, t, ms, out, true)
        const length = e.duration(i, out, t, true)
        assert.deepEqual(hit(0), pose)
        assert.deepEqual(hit(length), out ? [] : e.nib())
        if (i < 4) assert.equal(length, out ? 242 : 390)
        else if (i < 8) assert.equal(length, 62 + (out ? [385, 445, 365, 365] : [515, 570, 490, 501])[i - 4])
        else {
          assert.equal(length, (1 - pose.fog) * (out ? 7 : 382) + (out ? 242 : 126))
          // Identical fog density, opposite velocities at the two half cycles.
          if (t === 875 || t === 2625) assert.equal(Math.sign(hit(0.00001).fog - pose.fog), t === 875 ? 1 : -1)
        }
      }
    }
  }
})
