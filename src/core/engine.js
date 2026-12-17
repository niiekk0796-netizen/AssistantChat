import {DEFAULT_LAYOUT, DEFAULT_DOCK} from './controls.js';
// Pure state machine. Message text, authentication tokens and attachments never enter it.
export const WARNING_MS = 4 * 60 * 1000;
export const DEFERRED_LIMIT_MS = 15 * 60 * 1000;
export function responseLimit(chat) { return chat.deferred ? DEFERRED_LIMIT_MS : 5 * 60 * 1000; }
export function warningDelay(chat) { return chat.deferred ? DEFERRED_LIMIT_MS - 60000 : WARNING_MS; }
export const DEFAULT_SETTINGS = {
  enabled: false, sound: true, notifications: true,
  repeat: false, volume: 0.7, widget: true,
  scheduleEnabled: false, workStart: '14:00', workEnd: '17:00',
  controlVersion: 1, layout: DEFAULT_LAYOUT, dock: DEFAULT_DOCK
};

export function newAccount(id) {
  return {id: String(id), chats: {}, updatedAt: 0};
}

function compare(a, b) {
  if (a.at !== b.at) return a.at - b.at;
  if (a.order > 0 && b.order > 0 && a.order !== b.order) return a.order - b.order;
  // Without a server sequence, a confirmed reply wins a same-millisecond tie.
  return Number(a.out) - Number(b.out) || String(a.id).localeCompare(String(b.id), 'en', {numeric: true});
}
function afterReply(message, chat) {
  if (message.at !== chat.lastOut) return message.at > chat.lastOut;
  return message.order > 0 && chat.lastOutOrder > 0 && message.order > chat.lastOutOrder;
}

export function updateCatalogue(account, entries, favoritesKnown) {
  for (const entry of entries) {
    if (!/^\d+__\d+__\d+$/.test(entry.id)) continue;
    const chat = account.chats[entry.id] ||= {
      id: entry.id, name: entry.name, pinned: false, known: false,
      firstIn: null, lastIn: 0, lastOut: 0, lastOutOrder: 0, seen: [], recentIn: [],
      remindedFor: null, remindedAt: 0, dismissedThrough: 0, dismissedOrder: 0, lastInOrder: 0, deferred: false
    };
    if (entry.name) chat.name = String(entry.name).slice(0, 120);
    if (favoritesKnown) chat.pinned = entry.pinned === true;
  }
}

export function applyMessages(account, messages, now = Date.now()) {
  const alerts = [];
  // Ordering matters when a batch contains both a question and a confirmed answer.
  const ordered = messages.filter(m => account.chats[m.chatId] && m.id &&
    Number.isFinite(m.at) && m.at > 0 && m.at <= now + 60000 &&
    typeof m.out === 'boolean').sort(compare);
  for (const m of ordered) {
    const chat = account.chats[m.chatId];
    const id = String(m.id);
    const alreadySeen = chat.seen.includes(id);
    // A confirmed answer may repair a saved record whose direction was previously unknown/wrong.
    // Incoming duplicates still must not start another timer or make another sound.
    if (alreadySeen && !m.out) continue;
    if (!alreadySeen) {
      chat.seen.push(id);
      if (chat.seen.length > 300) chat.seen.splice(0, chat.seen.length - 300);
    }
    chat.known = true;
    if (m.out) {
      if (m.at < chat.lastOut || m.at === chat.lastOut && m.order > 0 &&
        chat.lastOutOrder > 0 && m.order < chat.lastOutOrder) continue;
      const previousFirstIn = chat.firstIn, previousOut = chat.lastOut;
      chat.lastOut = m.at;
      chat.lastOutOrder = m.at === previousOut ? Math.max(chat.lastOutOrder || 0, m.order || 0) : m.order || 0;
      chat.recentIn = chat.recentIn.filter(record => afterReply(record, chat));
      chat.firstIn = chat.recentIn.length ? Math.min(...chat.recentIn.map(r => r.at)) : null;
      if (chat.firstIn === null) {chat.lastIn = 0; chat.lastInOrder = 0; chat.deferred = false;}
      if (chat.firstIn !== previousFirstIn) {chat.remindedFor = null; chat.deferred = false;}
    } else {
      const afterDismiss = m.at > chat.dismissedThrough || m.at === chat.dismissedThrough &&
        (m.order > 0 && chat.dismissedOrder > 0 ? m.order > chat.dismissedOrder : m.live && !alreadySeen);
      if (!afterReply(m, chat) || !afterDismiss) continue;
      const alreadyWaiting = chat.firstIn !== null;
      chat.recentIn.push({at: m.at, order: m.order || 0});
      // Preserve the first pending timestamp even across long message bursts.
      if (chat.recentIn.length > 300) chat.recentIn.splice(1, chat.recentIn.length - 300);
      chat.firstIn = alreadyWaiting ? Math.min(chat.firstIn, m.at) : m.at;
      if (m.at >= chat.lastIn) {
        chat.lastInOrder = m.at === chat.lastIn ? Math.max(chat.lastInOrder || 0, m.order || 0) : m.order || 0;
        chat.lastIn = m.at;
      }
      if (!alreadyWaiting) {chat.remindedFor = null; chat.deferred = false;}
      if (m.live) alerts.push({kind: 'new', chatId: chat.id});
    }
  }
  return alerts;
}

export function deferChat(account, chatId) {
  const chat = account?.chats[chatId];
  if (!chat || chat.firstIn === null || chat.deferred) return false;
  chat.deferred = true;
  chat.remindedFor = null; chat.remindedAt = 0;
  return true;
}
export function hideChat(account, chatId) {
  const chat = account?.chats[chatId];
  if (!chat || chat.firstIn === null) return false;
  chat.dismissedThrough = Math.max(chat.dismissedThrough || 0, chat.lastIn || chat.firstIn);
  chat.dismissedOrder = chat.lastInOrder || 0;
  chat.firstIn = null; chat.recentIn = []; chat.deferred = false;
  chat.remindedFor = null; chat.remindedAt = 0;
  return true;
}

export function dueReminders(account, settings, now = Date.now()) {
  if (!settings.enabled) return [];
  const result = [];
  for (const chat of Object.values(account.chats)) {
    if (chat.firstIn === null || now < chat.firstIn + warningDelay(chat)) continue;
    if (chat.remindedFor === chat.firstIn &&
      (!settings.repeat || now < chat.remindedAt + 60000)) continue;
    chat.remindedFor = chat.firstIn;
    chat.remindedAt = now;
    result.push({kind: 'due', chatId: chat.id});
  }
  return result;
}

export function nextDeadline(account, settings, now = Date.now()) {
  if (!settings.enabled) return null;
  const dates = Object.values(account.chats).filter(c => c.firstIn !== null).map(c => {
    if (c.remindedFor !== c.firstIn) return c.firstIn + warningDelay(c);
    return settings.repeat ? c.remindedAt + 60000 : Infinity;
  });
  const next = Math.min(...dates);
  return Number.isFinite(next) ? Math.max(now + 1000, next) : null;
}

export function waitingChats(account) {
  return Object.values(account?.chats || {}).filter(c => c.firstIn !== null)
    .sort((a, b) => a.firstIn - b.firstIn);
}
