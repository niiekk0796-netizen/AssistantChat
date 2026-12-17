(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const CHANNEL = 'shkolkovo-reply-assistant-v1';
  let accountId = '', host, widget, latestView;
  let bridgeSeen = false;
  const selections = new Map();
  function selectChat(chatId) {
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      const timeout = setTimeout(() => {
        selections.delete(requestId);
        reject(new Error('Не удалось выбрать чат. Обновите страницу или выберите ребёнка в левом списке.'));
      }, 4000);
      selections.set(requestId, {resolve, reject, timeout});
      window.postMessage({channel: CHANNEL, command: 'SELECT_CHAT', requestId, accountId, chatId}, location.origin);
    });
  }
  async function request(message) {
    const result = await api.runtime.sendMessage({...message, accountId});
    if (result?.error) throw new Error(result.error);
    return result;
  }
  async function refreshView() {
    const response = await request({type: 'GET_VIEW'});
    if (response?.view) updateWidget(response.view);
  }
  async function control(message) {
    const response = await request(message);
    if (response?.view) updateWidget(response.view);
    return response;
  }
  function ensureWidget() {
    if (host?.isConnected || !document.body || !/^\/chat\/?$/.test(location.pathname)) return;
    host = document.createElement('div'); host.id = 'shkolkovo-reply-assistant';
    const root = host.attachShadow({mode: 'closed'});
    widget = SchoolAssistantUI.createMini(root, {
      onOpen: chatId => request({type: 'OPEN_CHAT', chatId}),
      onDefer: chatId => control({type: 'DEFER_CHAT', chatId}),
      onHide: chatId => control({type: 'HIDE_CHAT', chatId}),
      onPower: enabled => control({type: 'SET_POWER', enabled}),
      onSchedule: settings => control({type: 'SET_SCHEDULE', ...settings}),
      onLayout: layout => control({type: 'SET_LAYOUT', layout}),
      onDock: dock => control({type: 'SET_DOCK', dock}),
      onWidget: visible => control({type: 'SET_WIDGET', visible}),
      onRefresh: refreshView
    });
    document.body.append(host);
    if (latestView) widget.setView(latestView);
  }
  window.addEventListener('message', event => {
    if ((event.source !== window && event.source !== null) || event.origin !== location.origin) return;
    const p = event.data;
    if (p?.channel === CHANNEL && p.command === 'SELECT_CHAT_RESULT') {
      const selection = selections.get(p.requestId);
      if (!selection) return;
      selections.delete(p.requestId); clearTimeout(selection.timeout);
      if (p.ok) selection.resolve({ok: true});
      else selection.reject(new Error(p.error || 'Не удалось выбрать чат.'));
      return;
    }
    if (!p || p.channel !== CHANNEL || !Array.isArray(p.chats) || !Array.isArray(p.messages)) return;
    bridgeSeen = true;
    accountId = /^\d+$/.test(p.accountId) ? p.accountId : '';
    request({type: 'OBSERVE', packet: p}).then(response => {
      if (response?.view) updateWidget(response.view);
    }).catch(() => {
      widget?.showNotice('Обновите страницу для подключения помощника.');
    });
  });
  function updateWidget(view) {
    const justEnabled = view.settings.enabled && !latestView?.settings.enabled;
    latestView = view;
    ensureWidget();
    widget?.setView(view);
    if (justEnabled) window.dispatchEvent(new Event('shkolkovo-assistant-ready'));
  }
  document.addEventListener('pointerdown', event => {
    if (widget?.isOpen() && !event.composedPath().includes(host)) widget.close();
  });
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'SELECT_CHAT') {
      if (message.accountId !== accountId) { respond({error: 'В этой вкладке открыт другой аккаунт.'}); return; }
      selectChat(message.chatId).then(respond, e => respond({error: e.message}));
      return true;
    } else if (message.type === 'VIEW' && (!accountId || message.view.accountId === accountId)) {
      updateWidget(message.view);
    } else if (message.type === 'TOAST' && message.accountId === accountId) {
      if (!latestView?.settings.enabled) return;
      // These events have persistent cards with live timers, so no disappearing copy is needed.
      if (message.pinned || message.kind === 'due') return;
      ensureWidget(); widget?.showToast(message.text);
    } else if (message.type === 'PING') respond({accountId});
  });
  setInterval(() => {
    if (latestView?.settings.enabled && latestView.powerUntil && Date.now() >= latestView.powerUntil) {
      updateWidget({...latestView, settings: {...latestView.settings, enabled: false}, waiting: [], powerUntil: null});
      control({type: 'SET_POWER', enabled: false}).catch(() => {});
    }
    widget?.tick();
  }, 1000);
  // Report injection independently of the page bridge, so missing site access and
  // a page adapter failure are distinguishable in the popup.
  function reportConnection() {
    if (!/^\/chat\/?$/.test(location.pathname)) return;
    request({type: 'CONTENT_STATUS', bridgeSeen}).then(response => {
      if (response?.view) updateWidget(response.view);
    }).catch(() => {});
  }
  reportConnection();
  setInterval(reportConnection, 10000);
  window.dispatchEvent(new Event('shkolkovo-assistant-ready'));
  document.addEventListener('DOMContentLoaded', ensureWidget, {once: true});
})();
