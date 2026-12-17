import {connectionIssue} from './connection.js';
import {playAudio, stopAudio, notificationOptions} from '../platform/runtime.js';
import {DEFAULT_SETTINGS, newAccount, updateCatalogue, applyMessages,
  dueReminders, nextDeadline, waitingChats, WARNING_MS, deferChat, hideChat, warningDelay, responseLimit} from '../core/engine.js';
import {normalizeLayout, normalizeDock, workWindow} from '../core/controls.js';

const api = globalThis.browser ?? globalThis.chrome;

let state, sessions = {}, powerUntil = null;
let serial = Promise.resolve();
const loaded = (async () => {
  const saved = await api.storage.local.get(['assistantState']);
  state = saved.assistantState || {accounts: {}, settings: {...DEFAULT_SETTINGS}};
  const migrate = state.settings.controlVersion !== DEFAULT_SETTINGS.controlVersion;
  state.settings = {...DEFAULT_SETTINGS, ...state.settings, layout: normalizeLayout(state.settings.layout), dock: normalizeDock(state.settings.dock)};
  state.settings.controlVersion = DEFAULT_SETTINGS.controlVersion;
  if (migrate) state.settings.widget = true;
  const session = await api.storage.session.get(['monitors', 'activation']);
  sessions = session.monitors || {};
  state.settings.enabled = !migrate && session.activation?.enabled === true;
  powerUntil = state.settings.enabled ? session.activation?.until || null : null;
  await api.alarms.create('health', {periodInMinutes: 0.5});
})();
function enqueue(fn, reportErrors = true) {
  const result = serial.then(() => loaded).then(fn);
  serial = result.catch(error => {if (reportErrors) console.error('Помощник:', error);});
  return result;
}
async function save() {
  // Activation belongs to this browser session. A new browser session always starts off.
  await api.storage.local.set({assistantState: {...state, settings: {...state.settings, enabled: false}}});
  await api.storage.session.set({activation: {enabled: state.settings.enabled, until: powerUntil}});
}
async function stopOutputs() {
  await stopAudio();
  const notifications = await api.notifications.getAll();
  await Promise.all(Object.keys(notifications).filter(id => id.startsWith('school:')).map(id => api.notifications.clear(id)));
}
async function checkPower() {
  if (!state.settings.enabled) return;
  const window = workWindow(state.settings);
  if ((powerUntil && Date.now() >= powerUntil) || !window.inside) {
    state.settings.enabled = false; powerUntil = null;
    await stopOutputs(); await save();
  }
}
async function setPower(enabled) {
  if (enabled) {
    const window = workWindow(state.settings);
    if (!window.inside) throw new Error(`Включение доступно с ${state.settings.workStart} до ${state.settings.workEnd} по времени компьютера.`);
    state.settings.enabled = true; powerUntil = window.until;
  } else {
    state.settings.enabled = false; powerUntil = null; await stopOutputs();
  }
  await save(); await tick();
}
function trustedControl(sender) {
  return !sender.tab || String(sender.url || '').startsWith(api.runtime.getURL('')) || validTab(sender);
}
function accountSessions(accountId) {
  return Object.values(sessions).filter(s => s.accountId === accountId);
}
function healthy(accountId) {
  return accountSessions(accountId).some(s => s.ready && s.online && Date.now() - s.at < 45000);
}
function selectedAccount(id) {
  if (id && state.accounts[id]) return id;
  const recent = Object.values(sessions).sort((a, b) => b.at - a.at)[0];
  return recent?.accountId || Object.keys(state.accounts)[0] || '';
}
function viewFor(id) {
  const accountId = selectedAccount(id), account = state.accounts[accountId];
  const chats = Object.values(account?.chats || {});
  const monitors = accountSessions(accountId);
  return {
    accountId, settings: state.settings, healthy: healthy(accountId), powerUntil,
    lastSeen: Math.max(0, ...monitors.map(s => s.at)),
    total: chats.length, pinned: chats.filter(c => c.pinned).length,
    unknown: chats.filter(c => !c.known).length,
    pinnedChildren: chats.filter(c => c.pinned).map(c => ({id: c.id, name: c.name,
      pinned: true, known: c.known, firstIn: state.settings.enabled ? c.firstIn : null,
      deferred: !!c.deferred, warningMs: warningDelay(c), limitMs: responseLimit(c)})),
    waiting: (state.settings.enabled ? waitingChats(account) : []).map(c => ({id: c.id, name: c.name, pinned: c.pinned,
      firstIn: c.firstIn, reminded: c.remindedFor === c.firstIn, deferred: !!c.deferred,
      warningMs: warningDelay(c), limitMs: responseLimit(c)})),
    warningMs: WARNING_MS
  };
}
async function broadcast(id) {
  const view = viewFor(id);
  for (const [tabId, s] of Object.entries(sessions)) {
    if (s.accountId === id) api.tabs.sendMessage(Number(tabId), {type: 'VIEW', view}).catch(() => {});
  }
  api.runtime.sendMessage({type: 'VIEW', view}).catch(() => {});
  await updateBadge();
}
async function updateBadge() {
  const all = Object.values(state.accounts).flatMap(waitingChats);
  const overdue = all.filter(c => Date.now() >= c.firstIn + warningDelay(c)).length;
  await api.action.setBadgeText({text: state.settings.enabled ?
    (overdue ? String(overdue) : all.length ? String(all.length) : '') : 'Ⅱ'});
  await api.action.setBadgeBackgroundColor({color: overdue ? '#b5464c' : '#65508b'});
  await api.action.setTitle({title: `Помощник Школково · ждут ${all.length}, пора ответить: ${overdue}`});
}
async function scheduleDeadline() {
  if (state.settings.enabled && powerUntil) await api.alarms.create('work-end', {when: powerUntil});
  else await api.alarms.clear('work-end');
  const deadlines = Object.values(state.accounts).map(a => nextDeadline(a, state.settings))
    .filter(t => t !== null);
  const next = Math.min(...deadlines);
  if (Number.isFinite(next)) await api.alarms.create('deadline', {when: next});
  else await api.alarms.clear('deadline');
}
async function play(file, volume) {
  try {
    const response = await playAudio(file, volume);
    if (!response?.ok) throw new Error(response?.error || 'Нет звука');
    await api.storage.session.set({audioError: ''});
  } catch (error) {
    await api.storage.session.set({audioError: String(error.message)});
  }
}
async function signal(accountId, alerts) {
  if (!state.settings.enabled || !alerts.length) return;
  const account = state.accounts[accountId];
  // Digest bursts by sound and event type; every child's name stays in the waiting list.
  const groups = new Map();
  for (const alert of alerts) {
    const chat = account.chats[alert.chatId];
    if (!chat) continue;
    const groupKey = `${alert.kind}:${chat.pinned}:${responseLimit(chat)}`;
    if (!groups.has(groupKey)) groups.set(groupKey, {kind: alert.kind, pinned: chat.pinned, chats: new Map()});
    groups.get(groupKey).chats.set(chat.id, chat);
  }
  for (const group of groups.values()) {
    await checkPower();
    if (!state.settings.enabled) break;
    const chats = [...group.chats.values()], isDue = group.kind === 'due';
    const symbol = group.pinned ? '★' : '☆';
    const names = chats.map(c => c.name).slice(0, 5).join(', ');
    const title = isDue ? `${symbol} Пора ответить` : `${symbol} Новое сообщение`;
    const elapsed = Math.floor((Date.now() - Math.min(...chats.map(c => c.firstIn || Date.now()))) / 60000);
    const limitMinutes = responseLimit(chats[0]) / 60000;
    const body = isDue ? `${names}${chats.length > 5 ? ` и ещё ${chats.length - 5}` : ''}. Ожидание ${elapsed} мин. Лимит — ${limitMinutes} мин.` : names;
    if (state.settings.sound) {
      await play(`${isDue ? 'reminder' : 'message'}-${group.pinned ? 'starred' : 'other'}.wav`, state.settings.volume);
    }
    await checkPower();
    if (!state.settings.enabled) break;
    if (state.settings.notifications) {
      try {
        const notificationId = `school:${accountId}:${chats[0].id}`;
        await api.notifications.create(notificationId, {type: 'basic', iconUrl: 'assets/icons/icon128.png',
          title, message: body, ...notificationOptions(isDue)});
        await api.storage.session.set({notificationError: ''});
      } catch (e) {
        await api.storage.session.set({notificationError: e.message});
      }
    }
    for (const s of accountSessions(accountId)) {
      api.tabs.sendMessage(s.tabId, {type: 'TOAST', accountId, kind: group.kind,
        pinned: group.pinned, text: `${title}\n${body}`}).catch(() => {});
    }
  }
}
async function tick() {
  await checkPower();
  for (const [accountId, account] of Object.entries(state.accounts)) {
    // Keep saved timers while disconnected. Reconcile history before issuing reminders again.
    if (healthy(accountId)) await signal(accountId, dueReminders(account, state.settings));
    await broadcast(accountId);
  }
  await save();
  // Offline deadlines are checked by the health alarm instead of a tight past-deadline loop.
  const deadlines = Object.values(state.accounts).filter(a => healthy(a.id))
    .map(a => nextDeadline(a, state.settings)).filter(t => t !== null);
  const next = Math.min(...deadlines);
  if (Number.isFinite(next)) await api.alarms.create('deadline', {when: next});
  else await api.alarms.clear('deadline');
  if (state.settings.enabled && powerUntil) await api.alarms.create('work-end', {when: powerUntil});
  else await api.alarms.clear('work-end');
}
function validTab(sender) {
  return sender.tab && /^https:\/\/1\.shkolkovo\.online\/chat\/?(?:[?#]|$)/.test(sender.url || sender.tab.url || '');
}
async function observe(packet, sender) {
  if (!validTab(sender)) throw new Error('Неверная вкладка');
  const id = /^\d+$/.test(packet.accountId) ? packet.accountId : '';
  sessions[sender.tab.id] = {...sessions[sender.tab.id], bridgeSeen: true, tabId: sender.tab.id, accountId: id, at: Date.now(),
    ready: packet.ready === true, online: packet.online === true};
  await api.storage.session.set({monitors: sessions});
  if (!id || !packet.ready) return {view: viewFor(id)};
  const account = state.accounts[id] ||= newAccount(id);
  const entries = Array.isArray(packet.chats) ? packet.chats.slice(0, 20000) : [];
  const messages = Array.isArray(packet.messages) ? packet.messages.slice(0, 10000) : [];
  const previouslyWaiting = new Set(waitingChats(account).map(c => c.id));
  updateCatalogue(account, entries, packet.favoritesKnown);
  const alerts = state.settings.enabled ? applyMessages(account, messages) : [];
  for (const chatId of previouslyWaiting) {
    if (account.chats[chatId]?.firstIn === null) {
      await api.notifications.clear(`school:${id}:${chatId}`);
    }
  }
  account.updatedAt = Date.now();
  if (state.settings.enabled && packet.online) {
    // Save the reminder marker before side effects so multiple tabs cannot repeat it.
    alerts.push(...dueReminders(account, state.settings));
    await save();
    await signal(id, alerts);
  }
  await save();
  await scheduleDeadline();
  await broadcast(id);
  return {view: viewFor(id)};
}
async function openChat(accountId, chatId) {
  if (!/^\d+__\d+__\d+$/.test(chatId || '')) throw new Error('Чат не найден');
  const candidates = accountSessions(accountId).sort((a, b) => b.at - a.at);
  if (!candidates.length) throw new Error('Сначала откройте Школково и войдите в нужный аккаунт.');
  const tabId = candidates[0].tabId;
  const tab = await api.tabs.update(tabId, {active: true});
  if (tab.windowId !== undefined) await api.windows.update(tab.windowId, {focused: true});
  const result = await api.tabs.sendMessage(tabId, {type: 'SELECT_CHAT', accountId, chatId});
  if (!result?.ok) throw new Error(result?.error || 'Обновите вкладку Школково и выберите ребёнка в левом списке.');
}
async function handle(message, sender) {
  await checkPower();
  switch (message.type) {
    case 'CONTENT_STATUS': {
      if (!validTab(sender)) throw new Error('Неверная вкладка');
      const previous = sessions[sender.tab.id] || {tabId: sender.tab.id, accountId: '', at: 0};
      sessions[sender.tab.id] = {...previous, contentAt: Date.now(), bridgeSeen: message.bridgeSeen === true};
      await api.storage.session.set({monitors: sessions});
      return {view: viewFor(previous.accountId)};
    }
    case 'OBSERVE': return observe(message.packet || {}, sender);
    case 'GET_VIEW': {
      let id = message.accountId;
      if (!id) {
        const [active] = await api.tabs.query({active: true, currentWindow: true});
        id = sessions[active?.id]?.accountId;
      }
      const diagnostics = await api.storage.session.get(['audioError', 'notificationError']);
      const origin = 'https://1.shkolkovo.online/*';
      const hasPermission = await api.permissions.contains({origins: [origin]});
      const tabs = await api.tabs.query({url: 'https://1.shkolkovo.online/chat*'});
      diagnostics.connection = connectionIssue({hasPermission, tabs, monitors: sessions});
      return {view: viewFor(id), diagnostics, hasSitePermission: hasPermission};
    }
    case 'SET_SETTINGS': {
      if (sender.tab && !String(sender.url).startsWith(api.runtime.getURL(''))) throw new Error('Неверный источник настроек');
      const s = message.settings || {};
      for (const k of ['sound', 'notifications', 'repeat', 'widget']) {
        if (typeof s[k] === 'boolean') state.settings[k] = s[k];
      }
      if (Number.isFinite(s.volume)) state.settings.volume = Math.max(0, Math.min(1, s.volume));
      if (typeof s.enabled === 'boolean') await setPower(s.enabled);
      await save(); await tick();
      return {view: viewFor(message.accountId)};
    }
    case 'SET_POWER': {
      if (!trustedControl(sender) || typeof message.enabled !== 'boolean') throw new Error('Неверная команда включения.');
      await setPower(message.enabled); return {view: viewFor(message.accountId)};
    }
    case 'SET_SCHEDULE': {
      if (!trustedControl(sender)) throw new Error('Неверный источник настроек.');
      const next = {...state.settings, scheduleEnabled: message.scheduleEnabled === true,
        workStart: message.workStart, workEnd: message.workEnd};
      // Validate both fields even when the time limit is currently off.
      workWindow({...next, scheduleEnabled: true});
      Object.assign(state.settings, {scheduleEnabled: next.scheduleEnabled, workStart: next.workStart, workEnd: next.workEnd});
      if (state.settings.enabled) {
        const window = workWindow(state.settings);
        if (window.inside) powerUntil = window.until;
        else {state.settings.enabled = false; powerUntil = null; await stopOutputs();}
      }
      await save(); await tick(); return {view: viewFor(message.accountId)};
    }
    case 'SET_LAYOUT': {
      if (!trustedControl(sender)) throw new Error('Неверный источник настроек.');
      state.settings.layout = normalizeLayout(message.layout);
      await save();
      for (const id of Object.keys(state.accounts)) await broadcast(id);
      return {view: viewFor(message.accountId)};
    }
    case 'SET_WIDGET': {
      if (!trustedControl(sender) || typeof message.visible !== 'boolean') throw new Error('Неверная команда видимости.');
      state.settings.widget = message.visible;
      await save();
      for (const id of Object.keys(state.accounts)) await broadcast(id);
      return {view: viewFor(message.accountId)};
    }
    case 'SET_DOCK': {
      if (!trustedControl(sender)) throw new Error('Неверный источник настроек.');
      state.settings.dock = normalizeDock(message.dock);
      await save();
      for (const id of Object.keys(state.accounts)) await broadcast(id);
      return {view: viewFor(message.accountId)};
    }
    case 'DEFER_CHAT':
    case 'HIDE_CHAT': {
      if (!trustedControl(sender) || !/^\d+__\d+__\d+$/.test(message.chatId || '')) throw new Error('Неверная команда для чата.');
      if (validTab(sender) && sessions[sender.tab.id]?.accountId !== message.accountId) throw new Error('В этой вкладке открыт другой аккаунт.');
      const account = state.accounts[message.accountId];
      if (!account?.chats[message.chatId]) throw new Error('Чат не найден.');
      if (message.type === 'DEFER_CHAT') deferChat(account, message.chatId);
      else hideChat(account, message.chatId);
      await api.notifications.clear(`school:${message.accountId}:${message.chatId}`);
      await save(); await tick();
      return {view: viewFor(message.accountId)};
    }
    case 'TEST_SOUND': {
      const file = ['message-starred.wav', 'message-other.wav', 'reminder-starred.wav', 'reminder-other.wav'].includes(message.file) ? message.file : 'message-starred.wav';
      await play(file, state.settings.volume);
      return {ok: true, diagnostics: await api.storage.session.get(['audioError'])};
    }
    case 'OPEN_CHAT': await openChat(message.accountId, message.chatId); return {ok: true};
    case 'OPEN_DASHBOARD': {
      const id = selectedAccount(message.accountId);
      await api.tabs.create({url: api.runtime.getURL(`src/popup/popup.html?account=${encodeURIComponent(id)}`)});
      return {ok: true};
    }
    default: return {};
  }
}
api.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.target === 'audio' || message.type === 'VIEW') return;
  enqueue(() => handle(message, sender), false).then(respond, e => respond({error: e.message}));
  return true;
});
api.alarms.onAlarm.addListener(() => { enqueue(tick); });
api.tabs.onRemoved.addListener(tabId => {
  enqueue(async () => {
    delete sessions[tabId];
    await api.storage.session.set({monitors: sessions});
    await tick();
  });
});
api.notifications.onClicked.addListener(id => {
  const match = /^school:(\d+):(\d+__\d+__\d+)$/.exec(id);
  if (match) enqueue(() => openChat(match[1], match[2])).catch(() => {});
});
api.runtime.onStartup.addListener(() => { enqueue(() => setPower(false)); });
api.runtime.onInstalled.addListener(() => { enqueue(() => setPower(false)); });
