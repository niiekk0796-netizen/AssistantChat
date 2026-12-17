(() => {
  'use strict';
  if (window.__shkolkovoReplyAssistant) return;
  window.__shkolkovoReplyAssistant = true;
  const CHANNEL = 'shkolkovo-reply-assistant-v1';
  let accountId = '', favorites = new Set(), favoritesKnown = false;
  let socket = null, controller = null, buffered = [], lastSignature = '';
  let lastSnapshotAt = 0, scheduled = false;
  const liveIds = new Map();

  function payload(value) {
    if (typeof value !== 'string') return value;
    try { return JSON.parse(value); } catch { return null; }
  }
  function key(message) {
    const parts = [message.ChannelId || 3, message.PlanId, message.UserId];
    return parts.every(v => Number.isSafeInteger(Number(v)) && Number(v) > 0)
      ? parts.join('__') : null;
  }
  function metadata(message, live, contextChatId) {
    if (!message || !['text', 'sticker'].includes(message.MessageType || (contextChatId ? 'text' : '')) ||
      message.IsRemoved) return null;
    let out;
    const actorId = Number(message.OperatorAuthorId) || Number(message.UserId);
    const actor = window.AAAbstractRepository?.GetEntity?.('users', actorId);
    if (Number(message.OperatorAuthorId) > 0 || actorId === Number(accountId) ||
      typeof actor?.Type === 'string' && actor.Type.length > 0) out = true;
    else if (typeof message.IsOut === 'boolean') out = message.IsOut;
    else if (message.OperatorAuthorId === 0) out = false;
    else return null; // An unknown direction must never silently become an incoming question.
    // Native history already owns the conversation. Individual reply records may omit
    // PlanId/UserId, so their own routing fields must not override this context.
    const chatId = contextChatId || key(message), at = Number(new Date(message.MessageDate));
    if (!chatId || !message.Id || !Number.isFinite(at)) return null;
    return {chatId, id: String(message.Id), at, out, live,
      order: Number(message.ConversationMessageId) || 0};
  }
  function renderedReplies(repo, chatId) {
    if (!/^\d+__\d+__\d+$/.test(chatId || '') || !document.querySelectorAll) return [];
    const result = [];
    for (const node of document.querySelectorAll('#scroll [id^="message-"]')) {
      const authorText = node.querySelector('[class*="chat__messegeInfo_info"]')?.textContent?.trim();
      const authorId = /^@user_(\d+)$/.exec(authorText || '')?.[1];
      if (!authorId) continue;
      const author = repo?.GetEntity?.('users', Number(authorId));
      if (authorId !== accountId && !(typeof author?.Type === 'string' && author.Type.length > 0)) continue;
      // Only inspect the message prop, never read or export the message body.
      const prop = Object.keys(node).find(k => k.startsWith('__reactProps$'));
      const children = prop ? node[prop]?.children : null;
      const component = Array.isArray(children) ? children.find(c => c?.props?.message) : children;
      const message = component?.props?.message;
      if (message?.IsRemoved || message?.MessageType === 'system') continue;
      const info = message && metadata(message, false, chatId);
      if (info) { result.push({...info, out: true}); continue; }
      // Conservative fallback to the site's displayed local minute. A later question
      // in that same minute is preserved until precise history becomes available.
      const text = node.querySelector('[class*="chat__messegeInfo_time"]')?.textContent?.trim();
      const date = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(text || '');
      if (!date) continue;
      const at = Number(new Date(+date[3], +date[2] - 1, +date[1], +date[4], +date[5]));
      if (Number.isFinite(at)) result.push({chatId, id: node.id.slice('message-'.length), at,
        out: true, live: false, order: 0});
    }
    return result;
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; snapshot(); }, 180);
  }
  function observeFrame(data) {
    if (typeof data !== 'string' || data.length > 8000000) return;
    let frame;
    try { frame = JSON.parse(data); } catch { return; }
    const p = payload(frame.Data?.Payload);
    if (frame.MessageType === 'me' && p?.Id) {
      accountId = String(p.Id);
      favorites = new Set((p.Favorites || []).map(String));
      favoritesKnown = true;
    } else if (frame.MessageType === 'favorites-add' && p?.ChatId) {
      favorites.add(String(p.ChatId));
    } else if (frame.MessageType === 'favorites-remove' && p?.ChatId) {
      favorites.delete(String(p.ChatId));
    } else if (frame.MessageType === 'messages' && Array.isArray(p?.Messages)) {
      for (const m of p.Messages) {
        const info = metadata(m, false, key(frame));
        if (info) buffered.push(info);
      }
    } else {
      if (['text', 'sticker'].includes(frame.MessageType) && frame.Id) {
        liveIds.set(String(frame.Id), Date.now());
      }
      const info = metadata(frame, true);
      if (info) buffered.push(info);
    }
    if (buffered.length > 3000) buffered = buffered.slice(-3000);
    schedule();
  }

  // Passive listener: no socket sends, token reads, message edits or read receipts.
  const NativeWebSocket = window.WebSocket;
  window.WebSocket = new Proxy(NativeWebSocket, {
    construct(Target, args, NewTarget) {
      const ws = Reflect.construct(Target, args, NewTarget);
      if (String(args[0]).includes('/api/crm_broadcast/v1/ws/chat')) {
        socket = ws;
        ws.addEventListener('message', e => {
          try { observeFrame(e.data); } catch { /* Never interrupt the site's handler. */ }
        });
        ws.addEventListener('open', schedule);
        ws.addEventListener('close', schedule);
      }
      return ws;
    }
  });

  function findController() {
    if (controller?.abstractRepository === window.AAAbstractRepository &&
      controller?.state && controller?.myId) return controller;
    controller = null;
    const element = document.querySelector('[class*="NewChat_chatListRow"], #chat-text-input, #scroll');
    if (!element) return null;
    const prop = Object.keys(element).find(k => k.startsWith('__reactFiber$'));
    let fiber = prop && element[prop];
    for (let i = 0; fiber && i < 100; i++, fiber = fiber.return) {
      const instance = fiber.stateNode;
      if (instance?.abstractRepository && instance?.historyRepository &&
        Array.isArray(instance.Favorites) && instance.state?.status) {
        controller = instance;
        break;
      }
    }
    return controller;
  }

  function snapshot() {
    if (!/^\/chat\/?$/.test(location.pathname)) return;
    try {
      const repo = window.AAAbstractRepository, history = window.AAHistoryRepository;
      const c = findController();
      if (c?.myId) accountId = String(c.myId);
      if (c && Array.isArray(c.Favorites)) {
        favorites = new Set(c.Favorites.map(String));
        favoritesKnown = true;
      }
      const ready = !!repo?.storage?.SiteChats?.items && !!accountId;
      const online = c ? c.state.status === 'online' : socket?.readyState === NativeWebSocket.OPEN;
      const chats = [];
      if (ready) {
        // The site's repository uses Map<id, cachedEntity>. Iterating the Map directly
        // yields [id, cachedEntity] tuples; only values contain .entity.
        const collection = repo.storage.SiteChats.items;
        const entries = typeof collection.values === 'function' ? collection.values() : collection;
        for (const item of entries) {
          const entity = item.entity, id = key(entity);
          if (!id) continue;
          const user = repo.GetEntity('users', entity.UserId);
          const name = user ? [user.FirstName, user.LastName].filter(Boolean).join(' ').trim()
            : `Ученик ${entity.UserId}`;
          chats.push({id, name: name || `Ученик ${entity.UserId}`, pinned: favorites.has(id),
            siteLastAt: Number(new Date(entity.LastMessageDate)) || 0});
        }
      }
      const messages = buffered.splice(0);
      if (ready && history?.storage) {
        for (const chat of chats) {
          const storage = history.storage[chat.id];
          if (!storage?.GetEntity) continue;
          const entity = storage.GetEntity();
          const items = entity?.toArray?.() || [];
          for (const m of items) {
            const info = metadata(m, liveIds.has(String(m.Id)), chat.id);
            if (info) messages.push(info);
          }
        }
      }
      if (ready) {
        const active = c?.state?.ActiveChat || history?.ActiveChat ||
          (typeof URLSearchParams === 'function' ? new URLSearchParams(location.search || '').get('chat') : '');
        messages.push(...renderedReplies(repo, active));
      }
      if (ready) {
        const existing = new Set(chats.map(c => c.id));
        for (const info of messages) {
          if (existing.has(info.chatId)) continue;
          const userId = Number(info.chatId.split('__')[2]);
          const user = repo.GetEntity('users', userId);
          const name = user ? [user.FirstName, user.LastName].filter(Boolean).join(' ').trim() : `Ученик ${userId}`;
          chats.push({id: info.chatId, name, pinned: favorites.has(info.chatId), siteLastAt: info.at});
          existing.add(info.chatId);
        }
      }
      // Keep newly received events even if the conversations catalogue arrives later.
      if (!ready) buffered.push(...messages);
      const packet = {channel: CHANNEL, accountId, ready, online, favoritesKnown,
        chats, messages: ready ? messages : [], at: Date.now()};
      const signature = JSON.stringify({...packet, at: 0});
      if (signature !== lastSignature || Date.now() - lastSnapshotAt >= 10000) {
        lastSignature = signature;
        lastSnapshotAt = Date.now();
        window.postMessage(packet, location.origin);
        for (const info of packet.messages) liveIds.delete(info.id);
      }
      for (const [id, at] of liveIds) if (Date.now() - at > 300000) liveIds.delete(id);
    } catch {
      window.postMessage({channel: CHANNEL, ready: false, online: false,
        accountId, chats: [], messages: [], at: Date.now()}, location.origin);
    }
  }
  window.addEventListener('shkolkovo-assistant-ready', () => {
    lastSignature = '';
    schedule();
  });
  window.addEventListener('message', event => {
    // Firefox may hide the source of messages sent by an extension compartment.
    if ((event.source !== window && event.source !== null) || event.origin !== location.origin) return;
    const request = event.data;
    if (request?.channel !== CHANNEL || request.command !== 'SELECT_CHAT' ||
      typeof request.requestId !== 'string') return;
    let error = '';
    try {
      const c = findController();
      if (!c?.myId || typeof c.onChatChange !== 'function') throw new Error('Обновите вкладку чата для подключения помощника.');
      if (String(c.myId) !== String(request.accountId)) throw new Error('В этой вкладке открыт другой аккаунт.');
      if (!/^\d+__\d+__\d+$/.test(request.chatId || '')) throw new Error('Чат не найден.');
      const collection = c.abstractRepository.storage.SiteChats.items;
      const entries = typeof collection.values === 'function' ? collection.values() : collection;
      if (![...entries].some(item => key(item.entity) === request.chatId)) throw new Error('Чата пока нет в списке сайта.');
      // Use exactly the site's normal selection handler. URL navigation does not select
      // an operator's conversation and can leave an empty history behind.
      c.onChatChange(request.chatId);
      schedule();
    } catch (e) { error = e.message; }
    window.postMessage({channel: CHANNEL, command: 'SELECT_CHAT_RESULT', requestId: request.requestId,
      ok: !error, error}, location.origin);
  });
  setInterval(snapshot, 2000);
  schedule();
})();
