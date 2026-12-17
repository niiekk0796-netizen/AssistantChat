import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {connectionIssue} from '../src/background/connection.js';

const origin = 'https://1.shkolkovo.online';
const channel = 'shkolkovo-reply-assistant-v1';
test('connection diagnosis distinguishes permissions, injection, bridge and site readiness', () => {
  const base = {hasPermission: true, tabs: [{id: 7, active: true}], monitors: {}, now: 100000};
  assert.match(connectionIssue({...base, hasPermission: false}), /Нет разрешения/);
  assert.match(connectionIssue({...base, tabs: []}), /Откройте/);
  assert.match(connectionIssue(base), /Скрипт помощника/);
  const connected = {contentAt: 99999, bridgeSeen: true, ready: true, online: true};
  const diagnose = monitor => connectionIssue({...base, monitors: {7: monitor}});
  assert.match(diagnose({...connected, bridgeSeen: false}), /данные страницы/);
  assert.match(diagnose({...connected, ready: false}), /список чатов/);
  assert.match(diagnose({...connected, online: false}), /отключении/);
  assert.equal(diagnose(connected), '');
});

test('content forwards Firefox messages with a hidden source and rejects other origins/windows', async () => {
  const listeners = new Map(), sent = [];
  const window = {addEventListener: (type, listener) => listeners.set(type, listener), dispatchEvent() {}};
  const browser = {runtime: {
    sendMessage: async message => { sent.push(message); return {}; },
    onMessage: {addListener() {}}
  }};
  const context = vm.createContext({window, browser,
    location: {origin, pathname: '/chat'},
    document: {body: null, addEventListener() {}},
    setInterval() {}, setTimeout() {}, clearTimeout() {}, Event: class {},
  });
  vm.runInContext(await readFile(new URL('../src/content/content.js', import.meta.url), 'utf8'), context);
  assert.equal(sent[0].type, 'CONTENT_STATUS');
  const packet = {channel, accountId: '42', chats: [], messages: [], ready: true, online: true};
  const receive = listeners.get('message');
  receive({source: null, origin, data: packet});
  await Promise.resolve();
  assert.equal(sent.filter(message => message.type === 'OBSERVE').length, 1);
  assert.equal(sent.at(-1).packet.ready, true);
  receive({source: {}, origin, data: packet});
  receive({source: null, origin: 'https://example.com', data: packet});
  assert.equal(sent.filter(message => message.type === 'OBSERVE').length, 1);
});

test('page bridge accepts Firefox selection requests with a hidden source', async () => {
  const listeners = new Map(), replies = [];
  const window = {WebSocket: class {},
    addEventListener: (type, listener) => listeners.set(type, listener),
    postMessage: message => replies.push(message)};
  vm.runInNewContext(await readFile(new URL('../src/content/bridge.js', import.meta.url), 'utf8'), {
    window, location: {origin, pathname: '/chat'}, document: {querySelector: () => null},
    setInterval() {}, setTimeout() {}
  });
  const receive = listeners.get('message');
  const request = {channel, command: 'SELECT_CHAT', requestId: 'request-1', accountId: '42', chatId: '3__2__1'};
  receive({source: null, origin, data: request});
  assert.equal(replies[0].command, 'SELECT_CHAT_RESULT');
  assert.equal(replies[0].requestId, request.requestId);
  receive({source: null, origin: 'https://example.com', data: request});
  assert.equal(replies.length, 1);
});
