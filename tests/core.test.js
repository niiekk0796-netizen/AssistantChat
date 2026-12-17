import test from 'node:test';
import assert from 'node:assert/strict';
import {newAccount, updateCatalogue, applyMessages, deferChat, hideChat, dueReminders, nextDeadline, waitingChats, DEFAULT_SETTINGS} from '../src/core/engine.js';
import {workWindow, parseTime, normalizeLayout} from '../src/core/controls.js';
const chatId = '1__2__3';
function fixture() {
  const account = newAccount('1');
  updateCatalogue(account, [{id: chatId, name: 'Ученик', pinned: true}], true);
  return account;
}
const message = (id, at, out = false) => ({id, chatId, at, out, live: true});
const enabled = {...DEFAULT_SETTINGS, enabled: true};

test('incoming bursts retain the earliest question; duplicate history emits no new alert', () => {
  const account = fixture();
  const first = message('a', 1000);
  assert.equal(applyMessages(account, [first], 5000).length, 1);
  applyMessages(account, [message('b', 2000)], 5000);
  assert.deepEqual(applyMessages(account, [first], 5000), []);
  assert.equal(account.chats[chatId].firstIn, 1000);
});
test('out-of-order history clears answered questions and retains later questions', () => {
  const account = fixture();
  applyMessages(account, [message('c', 3000), message('b', 2000, true), message('a', 1000)], 5000);
  assert.equal(account.chats[chatId].firstIn, 3000);
  applyMessages(account, [message('d', 4000, true)], 5000);
  assert.deepEqual(waitingChats(account), []);
});
test('deferral preserves elapsed time and moves the warning to fourteen minutes', () => {
  const account = fixture();
  applyMessages(account, [message('a', 1000)], 5000);
  assert.equal(deferChat(account, chatId), true);
  assert.equal(deferChat(account, chatId), false);
  assert.equal(account.chats[chatId].firstIn, 1000);
  assert.deepEqual(dueReminders(account, enabled, 840999), []);
  assert.equal(dueReminders(account, enabled, 841000).length, 1);
  assert.deepEqual(dueReminders(account, enabled, 901000), []);
});
test('hidden history stays hidden until a fresh question arrives with normal limit', () => {
  const account = fixture();
  applyMessages(account, [message('a', 1000)], 5000);
  deferChat(account, chatId);
  hideChat(account, chatId);
  applyMessages(account, [message('old', 900)], 5000);
  assert.equal(account.chats[chatId].firstIn, null);
  applyMessages(account, [message('b', 2000)], 5000);
  assert.equal(account.chats[chatId].firstIn, 2000);
  assert.equal(account.chats[chatId].deferred, false);
});
test('reminders respect power, exact threshold, and repetition interval', () => {
  const account = fixture();
  applyMessages(account, [message('a', 1000)], 5000);
  assert.deepEqual(dueReminders(account, DEFAULT_SETTINGS, 241000), []);
  assert.equal(nextDeadline(account, enabled, 5000), 241000);
  assert.deepEqual(dueReminders(account, enabled, 240999), []);
  assert.equal(dueReminders(account, enabled, 241000).length, 1);
  const repeat = {...enabled, repeat: true};
  assert.deepEqual(dueReminders(account, repeat, 300999), []);
  assert.equal(dueReminders(account, repeat, 301000).length, 1);
});
const at = (day, hours, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime();
test('working hours include opening and exclude closing; overnight ends next day', () => {
  const day = {scheduleEnabled: true, workStart: '14:00', workEnd: '17:00'};
  assert.equal(workWindow(day, at(17, 14)).inside, true);
  assert.equal(workWindow(day, at(17, 17)).inside, false);
  const night = {...day, workStart: '22:00', workEnd: '02:00'};
  assert.deepEqual(workWindow(night, at(17, 23)), {inside: true, until: at(18, 2)});
  assert.deepEqual(workWindow(night, at(18, 1)), {inside: true, until: at(18, 2)});
  assert.equal(workWindow(night, at(18, 2)).inside, false);
});
test('invalid hours are rejected and layout dimensions are bounded', () => {
  assert.throws(() => parseTime('24:00'));
  assert.throws(() => parseTime('9:00'));
  assert.throws(() => workWindow({scheduleEnabled: true, workStart: '14:00', workEnd: '14:00'}));
  assert.deepEqual(normalizeLayout({mini: {width: 9999, height: -10}}).mini, {width: 700, height: 300});
});
