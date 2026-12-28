// What the laptop stores while versions are compared, and the cut files: node tests/rank.mjs <http://127.0.0.1:5281/>
// The server must run with tests/serve.py, on a copy of the notes.
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
const at = process.argv[2]
if (/:5230/.test(at)) throw new Error('5230 is the real page')
const id = 'drone-0103'
const [A, B] = ['test-3-20k-steps', 'test-1-current-recipe']
const post = async (b, to = 'rank', type = 'application/json') => { const r = await fetch(at + to, { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(b) }); return [r.status, await r.text()] }
const rows = async () => (await fetch(at + 'splats')).json()
const trial = async () => (await rows()).find((r) => r.id === id).trial
const before = JSON.stringify((await rows()).map((r) => [r.id, r.verdict, r.judged, r.comments]))
const n = (await trial()).log?.length ?? 0
const key = () => 'test-' + Math.random().toString(36).slice(2, 14).padEnd(10, '0')
const k = key()
for (let i = 0; i < 3; i++) assert.equal((await post({ id, key: k, a: A, b: B, win: 'a', blind: true }))[0], 200)
assert.equal((await trial()).log.length, n + 1, 'sent three times, stored once')
const many = Array.from({ length: 12 }, key)
await Promise.all(many.map((key) => post({ id, key, a: A, b: B, win: 'same' })))
assert.equal((await trial()).log.length, n + 13, 'twelve devices at once lose nothing')
await Promise.all([...many, many[0]].map((undo) => post({ id, undo })))
const k2 = key()
assert.equal((await post({ id, key: k2, order: [[B], [A]] }))[0], 200)
assert.deepEqual((await trial()).log.slice(n).map((s) => s.key), [k, k2])
for (const undo of [k, k2, k2]) assert.equal((await post({ id, undo }))[0], 200)
assert.equal((await trial()).log.length, n)
assert.equal((await post({ id, way: A, words: ' Dächer schärfer 🙂 ' }))[0], 200)
assert.equal((await trial()).words[A], 'Dächer schärfer 🙂')
await post({ id, way: A, words: '' }); assert.equal((await trial()).words[A], undefined)
for (const bad of [{}, [], null, 'x', { id }, { id: 'nowhere', key: key(), order: [[A]] }, { id, key: key(), order: [] }, { id, key: key(), order: [[A], [A]] }, { id, key: key(), order: [['../x']] }, { id, key: key(), order: [['test-99-gone']] }, { id, key: 'short', order: [[A]] }, { id, key: key(), a: A, b: A, win: 'a' }, { id, key: key(), a: A, b: B, win: 'x' }, { id, way: '../../x', words: 'x' }, { id, way: A, words: 7 }, { id, key: key(), a: [A], b: B, win: 'a' }, { id, key: key(), order: [[[A]]] }]) {
  const [s, why] = await post(bad)
  assert.equal(s, 400, JSON.stringify(bad) + s + why)
}
assert.equal((await post({ id, key: key(), order: [[A]] }, 'rank', 'text/plain'))[0] >= 400, true, 'not from another page')
assert.equal(JSON.stringify((await rows()).map((r) => [r.id, r.verdict, r.judged, r.comments])), before, 'decisions and comments are as they were')
// The cut files
const get = async (way) => { const r = await fetch(`${at}cut?id=${id}&way=${way}`); return [r.status, Buffer.from(await r.arrayBuffer())] }
const [s, file] = await get(A)
assert.equal(s, 200)
const raw = zlib.gunzipSync(file)
const points = raw.readUInt32LE(8)
assert(Math.abs(points - 562717) < 500); assert.equal(raw.length, 16 + points * 20)
assert.equal((await rows()).find((r) => r.id === id).ways.find((w) => w.way === A).cut.bytes, file.length)
for (const way of ['test-99', '..%2F..%2Fx', '', 'x'.repeat(80)]) assert.equal((await get(way))[0], 404, way)
console.log('answers and cut files: all fine')
