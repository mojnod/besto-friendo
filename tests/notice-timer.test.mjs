import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const exports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/design/notice-timer.ts', 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText, {exports});
function clock(recommend) {
  let time = 0, id = 0, expired = 0;
  const tasks = new Map();
  const timer = new exports.NoticeTimer({expire: () => expired++, recommend, now: () => time,
    schedule: (callback, delay) => {tasks.set(++id, {callback, at: time + delay}); return id;}, cancel: key => tasks.delete(key)});
  const advance = milliseconds => {time += milliseconds; for (const [key, task] of [...tasks]) if(task.at <= time) {tasks.delete(key); task.callback();}};
  return {timer, advance, expired: () => expired, deadlines: () => [...tasks.values()].map(task => task.at)};
}
const flush = async () => {await Promise.resolve(); await Promise.resolve();};
test('Undo has a longer lifetime than informational notices', () => {
  const c = clock(); c.timer.start(false); c.advance(4999); assert.equal(c.expired(), 0); c.advance(1); assert.equal(c.expired(), 1);
  c.timer.start(true); c.advance(7999); assert.equal(c.expired(), 1); c.advance(1); assert.equal(c.expired(), 2);
});
test('Android accessibility duration extends but never shortens notices', async () => {
  const c = clock(async () => 20000); c.timer.start(true); await flush(); assert.deepEqual(c.deadlines(), [20000]); c.advance(20000); assert.equal(c.expired(), 1);
  const shorter = clock(async () => 1000); shorter.timer.start(true); await flush(); shorter.advance(7999); assert.equal(shorter.expired(), 0); shorter.advance(1); assert.equal(shorter.expired(), 1);
});
test('Pending undo pauses expiry and resumes with the remaining duration', () => {
  const c = clock(); c.timer.start(true); c.advance(7000); const resume = c.timer.pause(); c.advance(60000); assert.equal(c.expired(), 0); assert.equal(resume(), true); c.advance(999); assert.equal(c.expired(), 0); c.advance(1); assert.equal(c.expired(), 1);
});
test('Late undo cannot dismiss a newer notice', () => {
  const c = clock(); c.timer.start(true); const resume = c.timer.pause(); c.timer.start(false); assert.equal(resume(), false); c.advance(5000); assert.equal(c.expired(), 1);
});
test('Late accessibility responses cannot reschedule a replaced notice', async () => {
  let resolve; const c = clock(() => new Promise(done => {resolve = done;})); c.timer.start(true); const old = resolve; c.timer.start(false); old(90000); await flush(); assert.deepEqual(c.deadlines(), [5000]); c.advance(5000); assert.equal(c.expired(), 1);
});
test('Accessibility duration arriving during undo extends the paused remaining time', async () => {
  let resolve; const c = clock(() => new Promise(done => {resolve = done;})); c.timer.start(true); c.advance(3000); const resume = c.timer.pause(); resolve(20000); await flush(); c.advance(50000); resume(); c.advance(16999); assert.equal(c.expired(), 0); c.advance(1); assert.equal(c.expired(), 1);
});
