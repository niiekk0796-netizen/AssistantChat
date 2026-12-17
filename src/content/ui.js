(() => {
  'use strict';
  function waiting(chat) { return Number.isFinite(chat.firstIn) && chat.firstIn > 0; }
  function selectChats(view, tab) {
    if (view.settings?.enabled === false && tab !== 'mine') return [];
    const source = tab === 'mine' ? (view.pinnedChildren || view.waiting.filter(c => c.pinned)) : view.waiting;
    return [...new Map(source.map(c => [c.id, view.settings?.enabled === false ? {...c, firstIn: null} : c])).values()].sort((a, b) => {
      if (waiting(a) && waiting(b)) return a.firstIn - b.firstIn || a.name.localeCompare(b.name, 'ru');
      if (waiting(a) !== waiting(b)) return waiting(a) ? -1 : 1;
      return a.name.localeCompare(b.name, 'ru');
    });
  }
  function duration(milliseconds) {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  function selectPersistent(view, now = Date.now()) {
    if (view.settings?.enabled === false || view.powerUntil && now >= view.powerUntil) return [];
    return selectChats(view, 'all').filter(chat => waiting(chat) &&
      (chat.pinned || chat.deferred || now - chat.firstIn >= (chat.warningMs || view.warningMs || 240000)));
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(className, text, click) {
    const node = el('button', className, text); node.type = 'button';
    node.addEventListener('click', click); return node;
  }
  function createQueue(container, {onOpen, onDefer, onHide, persistent = false} = {}) {
    let records = new Map(), latestRows = [], warningMs = 240000, monitoring = true;
    function tick(now = Date.now()) {
      for (const chat of latestRows) {
        const record = records.get(chat.id);
        if (!record) continue;
        const pending = waiting(chat), elapsed = pending ? Math.max(0, now - chat.firstIn) : 0;
        const warning = chat.warningMs || warningMs, limit = chat.limitMs || 300000;
        record.card.className = `card${chat.deferred && pending ? ' complex-task' : ''}${pending && elapsed >= warning ? ' due' : ''}`;
        record.time.textContent = pending ? duration(elapsed) : '—';
        record.time.setAttribute('aria-label', pending ? `Ожидание ${Math.floor(elapsed / 60000)} мин ${Math.floor(elapsed / 1000) % 60} сек` : 'Нет таймера ожидания');
        record.sub.textContent = !monitoring ? 'Помощник выключен' : pending ? elapsed >= limit ? `Лимит ${limit / 60000} минут превышен` :
          elapsed >= warning ? 'Пора ответить' : chat.deferred ? 'Лимит ответа — 15 минут' : 'Ждёт вашего ответа' :
          chat.known === false ? 'История ещё не загружена' : 'Нет ожидающего вопроса';
        record.progress.hidden = !pending;
        record.bar.style.width = `${Math.min(100, elapsed / limit * 100)}%`;
        record.open.textContent = pending ? 'Ответить ↗' : 'Открыть чат ↗';
        record.complex.hidden = !pending || !chat.deferred;
        if (record.defer) {
          record.defer.hidden = !pending; record.defer.disabled = !!chat.deferred || !!record.deferBusy;
          record.defer.textContent = chat.deferred ? 'Отложено · 15 мин' : 'Отложить';
        }
        if (record.hide) {record.hide.hidden = !pending; record.hide.disabled = !!record.hideBusy;}
        if (record.kind) record.kind.textContent = chat.deferred ? '⌛ Отложено · 15 минут' : chat.pinned ? '★ Ваш ребёнок ждёт ответа' : '❗ Ожидание 4+ минуты';
      }
    }
    function render(view, tab) {
      warningMs = view.warningMs || 240000;
      monitoring = view.settings?.enabled !== false;
      const rows = selectChats(view, tab), next = new Map();
      for (const chat of rows) {
        let record = records.get(chat.id);
        if (!record) {
          const card = el('article', 'card'), row = el('div', 'row'), name = el('div', 'name');
          const time = el('div', 'timer'), sub = el('div', 'sub'), progress = el('div', 'progress'), bar = el('i');
          const identity = el('div', 'identity'), complex = el('div', 'complex', 'Сложная задача'); complex.hidden = true;
          identity.append(name, complex);
          const actions = el('div', 'actions');
          const open = button('', 'Ответить ↗', () => onOpen?.(chat.id));
          open.title = 'Перейти в чат ребёнка'; actions.append(open);
          const run = (which, callback) => {
            const current = records.get(chat.id); if (!current || current[`${which}Busy`]) return;
            current[`${which}Busy`] = true; tick();
            Promise.resolve().then(() => callback(chat.id)).catch(() => {}).finally(() => {current[`${which}Busy`] = false; tick();});
          };
          const defer = onDefer ? button('defer', 'Отложить', () => run('defer', onDefer)) : null;
          if (defer) {defer.title = 'Сложная задача: лимит 15 минут от первого сообщения без ответа'; actions.append(defer);}
          const hide = onHide ? button('hide', 'Убрать', () => run('hide', onHide)) : null;
          if (hide) {hide.title = 'Убрать карточку до следующего нового сообщения ребёнка'; actions.append(hide);}
          const kind = persistent ? el('div', 'card-kind') : null;
          if (kind) card.append(kind);
          row.append(identity, time); progress.append(bar); card.append(row, sub, progress, actions);
          record = {card, name, time, sub, progress, bar, open, kind, complex, defer, hide};
        }
        record.name.textContent = `${chat.pinned ? '★' : '☆'} ${chat.name}`;
        next.set(chat.id, record);
      }
      const nextKeys = [...next.keys()];
      const changed = records.size !== next.size || [...records.keys()].some((key, index) => key !== nextKeys[index]);
      const wasEmpty = latestRows.length === 0;
      records = next; latestRows = rows;
      if (!rows.length) {
        const empty = el('div', 'empty');
        empty.append(el('strong', '', view.settings?.enabled === false && tab !== 'mine' ? 'Помощник выключен' : tab === 'mine' ? 'Пока нет закреплённых детей' :
          view.healthy ? 'Сейчас никто не ждёт ответа' : 'Откройте чат и обновите страницу'));
        empty.append(el('span', '', view.settings?.enabled === false && tab !== 'mine' ? 'Нажмите «Вкл», чтобы следить за ответами.' : tab === 'mine' ? 'Здесь появятся дети с закрашенной звёздочкой ★ на сайте.' :
          view.healthy ? 'Новые вопросы появятся здесь автоматически.' : 'Список появится после подключения.'));
        container.replaceChildren(empty);
      } else if (changed || wasEmpty) {
        const scroll = container.scrollTop;
        container.replaceChildren(...[...records.values()].map(r => r.card));
        container.scrollTop = scroll;
      }
      tick();
    }
    return {render, tick};
  }

  const miniCss = `:host{all:initial;color-scheme:light}*{box-sizing:border-box}[hidden]{display:none!important}
    button{font:13px/1.4 'Segoe UI',system-ui,sans-serif;cursor:pointer;background:#fff;border:1px solid #d5ccdc;
      border-radius:9px;color:#4f405f;padding:8px 11px}button:hover{filter:brightness(.95)}
    button:focus-visible{outline:2px solid #a68ae3;outline-offset:3px}button:disabled{opacity:.6;cursor:wait}
    .launcher{position:fixed;bottom:16px;right:22px;z-index:2147483646;background:#292542;color:#fff;display:flex;align-items:center;gap:4px;
      width:var(--launcher-w,300px);max-width:calc(100vw - 24px);min-height:var(--launcher-h,44px);border:1px solid #6f668d;border-radius:22px;padding:4px;box-shadow:0 4px 20px #0003}
    .pill{flex:1;min-width:0;background:transparent;color:#fff;border:0;padding:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .power{background:#d9e7ad;color:#29243c;border:0;min-width:49px}.power.on{background:#e8c1be}.gear{background:transparent;color:#e0d4ef;border:0;font-size:18px;padding:4px 8px}
    .mini{font:13px/1.45 'Segoe UI',system-ui,sans-serif;position:fixed;bottom:70px;right:22px;
      width:var(--mini-w,370px);height:var(--mini-h,520px);max-width:calc(100vw - 24px);max-height:calc(100dvh - var(--launcher-h,44px) - 50px);display:flex;flex-direction:column;
      background:#f8f6f1;color:#29263b;border:1px solid #cfc3dd;border-radius:17px;
      box-shadow:0 12px 48px #291b3d40;z-index:2147483646;overflow:hidden}
    .mini-header{background:#29243c;color:white;padding:16px 18px}.mini-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}
    h2{font-size:18px;margin:0;font-weight:600}.close{color:#e0d7ed;background:transparent;border:0;padding:0 5px;font-size:23px}
    .status{font-size:11px;color:#d9e7ad;margin-top:6px}.status.warn{color:#ffd090}
    .tabs{display:flex;gap:6px;padding:13px 14px 0}.tabs button{flex:1;background:transparent;border-color:#ddd4e5;white-space:nowrap}
    .tabs button[aria-selected=true]{background:#655080;color:white;border-color:#655080}
    .mini-header,.tabs,.hint,.mini-footer{flex-shrink:0}.hint{font-size:11px;color:#81758d;padding:8px 16px 6px}.queue{flex:1;padding:0 14px 8px;overflow-y:auto;overscroll-behavior:contain;min-height:60px}
    .mini.settings-panel{width:var(--settings-w,400px);height:var(--settings-h,560px)}.settings-panel .settings-body{padding:0 16px;overflow-y:auto;min-height:0;flex:1}
    .card{background:#fff;border:1px solid #e4dfe8;border-radius:11px;padding:12px;margin:7px 0}.card.due{background:#fff9f5;border-color:#d4867c}
    .row{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.identity{min-width:0}.complex{font-size:12px;color:#946d27;margin-top:3px}.name{font-size:13px;font-weight:600;overflow-wrap:anywhere;line-height:1.45}
    .timer{font-size:20px;line-height:1.1;white-space:nowrap;font-variant-numeric:tabular-nums}.due .timer{color:#a43f37}
    .sub{font-size:11px;color:#86778d;margin-top:5px}.actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.actions button{font-size:11px;padding:5px 9px;background:#655080;color:white;border-color:#655080}.actions .defer{background:#fff7e6;color:#805a17;border-color:#d4b578}.actions .hide{background:white;color:#715d77;border-color:#cfc3d9}
    .progress{height:3px;background:#eee8f0;overflow:hidden;border-radius:3px;margin-top:9px}.progress i{height:100%;display:block;background:#a78ac8}.due .progress i{background:#d88678}
    .empty{text-align:center;border:1px dashed #d5ccdf;border-radius:11px;padding:20px 12px;margin:8px 0;color:#7c6f87;font-size:12px}.empty strong{display:block;color:#463950;margin-bottom:6px;font-size:13px}
    .mini-footer{display:flex;justify-content:space-between;align-items:center;gap:8px;border-top:1px solid #e3dce7;padding:9px 14px;background:#f8f6f1;font-size:10px;color:#84778d}
    .mini-footer button{font-size:11px;padding:6px 9px}.notice{font-size:11px;color:#94452e;margin:0;padding:0 14px 8px;white-space:pre-line}
    .toast{font:14px/1.5 system-ui,sans-serif;position:fixed;bottom:calc(var(--launcher-h,44px) + 28px);right:22px;width:var(--toast-w,300px);min-height:min(var(--toast-h,110px),calc(100dvh - var(--launcher-h,44px) - 50px));max-width:calc(100vw - 24px);max-height:calc(100dvh - var(--launcher-h,44px) - 50px);overflow-y:auto;
      padding:16px 20px;background:#fff;color:#242039;border:2px solid #a68ae3;border-radius:16px;
      z-index:2147483646;box-shadow:0 8px 40px #0003;white-space:pre-line}
    .persistent{font:13px/1.45 'Segoe UI',system-ui,sans-serif;position:fixed;right:22px;bottom:calc(var(--launcher-h,44px) + 28px);width:var(--cards-w,340px);
      max-width:calc(100vw - 24px);max-height:min(65dvh,calc(100dvh - 100px));overflow-y:auto;overscroll-behavior:contain;
      z-index:2147483645;padding:3px;scrollbar-width:thin}
    .persistent .card{min-height:var(--cards-h,180px);border:2px solid #a68ae3;border-radius:20px;background:#fff;margin:0 0 9px;padding:15px 17px;box-shadow:0 5px 20px #291b3d20}
    .card.complex-task:not(.due){border-color:#c69a4c}.persistent .card.complex-task:not(.due){border-color:#c69a4c}.persistent .card.due{border-color:#db424c;background:#fff8f8}.persistent .card-kind{font-size:12px;color:#625077;margin-bottom:8px}
    .persistent .due .card-kind{color:#b3343d}.persistent .timer{font-size:22px}.persistent .name{font-size:14px}
    .mini{bottom:calc(var(--launcher-h,44px) + 28px)}
    :host([data-has-persistent]) .mini,:host([data-has-persistent]) .toast{right:calc(var(--cards-w,340px) + 42px)}
    @media(max-width:780px){:host([data-has-persistent]) .mini,:host([data-has-persistent]) .toast{right:12px}}
    @media(max-width:420px){.launcher,.mini,.toast,.persistent{right:12px}}`;
  function createMini(root, {onOpen, onDefer, onHide, onRefresh, onPower, onSchedule, onLayout, onDock, onWidget} = {}) {
    let view = null, tab = 'all', toastTimeout, drag = null, localDock = null, saveSequence = 0, suppressClick = false;
    const floating = globalThis.SchoolAssistantFloating;
    const style = el('style'); style.textContent = miniCss + `
      .launcher{touch-action:none;user-select:none;gap:2px}.launcher .pill{cursor:grab;padding:5px 2px}
      .launcher.dragging,.launcher.dragging .pill{cursor:grabbing}.grip{cursor:grab;background:transparent;border:0;color:#c7bddb;padding:4px;font-size:19px}
      .hide-launcher{background:transparent;color:#e0d4ef;border:0;font-size:11px;padding:5px 6px}
      .restore-launcher{position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:calc(100vw - 24px);min-height:34px;
        background:#fff;color:#655080;border:1px solid #b9a7ce;border-radius:12px;padding:7px 12px;font-size:12px;box-shadow:0 3px 14px #291b3d20}
      .notification-column{position:fixed;display:flex;flex-direction:column;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;z-index:2147483645;padding:0 3px}
      .notification-column .persistent,.notification-column .toast{position:static;flex-shrink:0;max-width:100%;max-height:none;overflow:visible;margin:0;padding:0}
      .notification-column .toast{padding:16px 20px;min-height:var(--toast-h,110px);margin-top:4px}
      .notification-column .persistent .card{margin:0 0 9px}.mini{max-height:calc(100dvh - 24px);z-index:2147483647}`;
    const mini = el('section', 'mini'); mini.hidden = true;
    mini.id = 'assistant-mini'; mini.setAttribute('role', 'dialog'); mini.setAttribute('aria-label', 'Помощник: список детей');
    const pill = button('pill', '⏱ Помощник · подключение…', () => {if (!suppressClick) setOpen(mini.hidden);});
    pill.title = 'Нажмите для списка детей или перетащите плашку';
    pill.setAttribute('aria-controls', mini.id); pill.setAttribute('aria-expanded', 'false');
    const power = button('power', 'Вкл', async () => {
      if (!view || power.disabled) return;
      power.disabled = true;
      try {const result = await onPower(!view.settings.enabled); if (result?.view) setView(result.view);}
      catch (e) {setOpen(true); showNotice(e.message);} finally {power.disabled = false;}
    });
    power.setAttribute('aria-label', 'Включить помощника'); power.disabled = true;
    const gear = button('gear', '⚙', () => openSettings(settingsPanel.hidden));
    gear.title = 'Настройки: часы работы и размеры'; gear.setAttribute('aria-label', 'Настройки');
    const grip = button('grip', '⠿', () => {});
    grip.setAttribute('aria-label', 'Переместить помощника'); grip.title = 'Перетащите; стрелки — перемещение, Home — сброс позиции';
    const hideLauncher = button('hide-launcher', 'Скрыть', async () => {
      if (hideLauncher.disabled) return;
      hideLauncher.disabled = true;
      try {const result = await onWidget?.(false); if (result?.view) {setView(result.view); restoreLauncher.focus();}}
      catch (e) {setOpen(true); showNotice(e.message);} finally {hideLauncher.disabled = false;}
    });
    hideLauncher.title = 'Свернуть плашку до маленькой кнопки «Развернуть помощник». Наблюдение продолжится.';
    const launcher = el('div', 'launcher'); launcher.append(grip, pill, power, gear, hideLauncher);
    launcher.id = 'assistant-launcher';
    const restoreLauncher = button('restore-launcher', '↗ Развернуть помощник', async () => {
      if (restoreLauncher.disabled) return;
      restoreLauncher.disabled = true;
      try {
        const result = await onWidget?.(true);
        if (result?.view) {setView(result.view); pill.focus();}
      } catch (e) {
        restoreLauncher.textContent = '↗ Повторить разворот';
        restoreLauncher.title = `${e.message} Если ошибка повторится, обновите страницу чата.`;
      } finally {restoreLauncher.disabled = false;}
    });
    restoreLauncher.hidden = true;
    restoreLauncher.setAttribute('aria-controls', launcher.id);
    restoreLauncher.title = 'Вернуть плашку на сохранённое место';
    const header = el('div', 'mini-header'), heading = el('div', 'mini-heading'), title = el('h2', '', 'Кто ждёт ответа');
    const close = button('close', '×', () => { setOpen(false); pill.focus(); });
    close.setAttribute('aria-label', 'Закрыть список'); heading.append(title, close);
    const status = el('div', 'status', 'Подключение…'); header.append(heading, status);
    const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Дети');
    const allTab = button('', 'Все · 0', () => changeTab('all'));
    const mineTab = button('', 'Мои дети ★ · 0', () => changeTab('mine'));
    allTab.id = 'assistant-all'; mineTab.id = 'assistant-mine';
    for (const b of [allTab, mineTab]) { b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'assistant-queue'); }
    tabs.append(allTab, mineTab);
    const hint = el('div', 'hint', 'Сначала те, кто ждёт дольше всех');
    const queue = el('div', 'queue'); queue.id = 'assistant-queue'; queue.setAttribute('role', 'tabpanel');
    const notice = el('p', 'notice'); notice.hidden = true;
    const actions = {onOpen: id => Promise.resolve(onOpen?.(id)).catch(e => showToast(e.message)),
      onDefer: onDefer ? id => Promise.resolve(onDefer(id)).catch(e => showToast(e.message)) : undefined,
      onHide: onHide ? id => Promise.resolve(onHide(id)).catch(e => showToast(e.message)) : undefined};
    const list = createQueue(queue, actions);
    const footer = el('div', 'mini-footer'), coverage = el('span', '', 'Напоминание — через 4 минуты');
    footer.append(coverage, button('', '⚙ Настройки', () => openSettings(true)));
    mini.append(header, tabs, hint, queue, notice, footer);
    const toast = el('aside', 'toast'); toast.hidden = true; toast.setAttribute('role', 'status');
    const persistent = el('section', 'persistent'); persistent.hidden = true;
    persistent.setAttribute('role', 'region'); persistent.setAttribute('aria-label', 'Дети, которым нужно ответить');
    const pinnedList = createQueue(persistent, {...actions, persistent: true});
    const settingsPanel = el('section', 'mini settings-panel'); settingsPanel.hidden = true;
    settingsPanel.setAttribute('role', 'dialog'); settingsPanel.setAttribute('aria-label', 'Настройки помощника');
    const settingsHeader = el('div', 'mini-header'), settingsHeading = el('div', 'mini-heading');
    const settingsClose = button('close', '×', () => {openSettings(false); gear.focus();}); settingsClose.setAttribute('aria-label', 'Закрыть настройки');
    settingsHeading.append(el('h2', '', 'Настройки'), settingsClose); settingsHeader.append(settingsHeading);
    const settingsBody = el('div', 'settings-body'), settingsNotice = el('p', 'notice'); settingsNotice.hidden = true;
    const controls = globalThis.SchoolAssistantSettings?.create(settingsBody, {onSchedule, onLayout, onDock});
    settingsPanel.append(settingsHeader, settingsBody, settingsNotice);
    const column = el('div', 'notification-column'); column.hidden = true; column.append(persistent, toast);
    root.append(style, column, mini, settingsPanel, launcher, restoreLauncher);
    function viewport() {return {width: window.innerWidth || 1280, height: window.innerHeight || 800};}
    function dock() {return localDock || view?.settings.dock || floating.DEFAULT_DOCK;}
    function reposition() {
      const g = floating.geometry({...viewport(), sizes: view?.settings.layout, dock: dock(), hasCards: !persistent.hidden, hasToast: !toast.hidden});
      for (const [node, box] of [[launcher, g.launcher], [mini, g.mini], [settingsPanel, g.settings]]) {
        Object.assign(node.style, {left: `${box.x}px`, top: `${box.y}px`, right: 'auto', bottom: 'auto', width: `${box.width}px`, height: `${box.height}px`, minHeight: '0'});
      }
      const n = g.notifications;
      column.hidden = persistent.hidden && toast.hidden;
      Object.assign(column.style, {left: `${n.x}px`, right: 'auto', width: `${n.width}px`, maxHeight: `${n.maxHeight}px`,
        top: n.edge === 'top' ? `${n.offset}px` : 'auto', bottom: n.edge === 'bottom' ? `${n.offset}px` : 'auto',
        alignItems: n.align === 'start' ? 'flex-start' : 'flex-end'});
      column.dataset.direction = n.direction;
      return g;
    }
    async function saveDock(next) {
      const sequence = ++saveSequence;
      localDock = floating.normalizeDock(next); reposition();
      try {
        const result = await onDock?.(localDock);
        if (sequence !== saveSequence) return;
        if (result?.view) {view = result.view; if (!drag) localDock = null; setView(view);}
        else if (view) {view = {...view, settings: {...view.settings, dock: localDock}}; localDock = null;}
      } catch (e) {if (sequence === saveSequence) {localDock = null; reposition(); showNotice(e.message); setOpen(true);}}
    }
    launcher.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.isPrimary === false || ![grip, pill].includes(e.target)) return;
      const g = reposition();
      suppressClick = false;
      drag = {id: e.pointerId, startX: e.clientX, startY: e.clientY, x: g.launcher.x, y: g.launcher.y, before: localDock, dock: dock(), moved: false};
    });
    function movePointer(e) {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      // Capture changes Chromium's click target. Leave ordinary clicks on the pill itself.
      if (!drag.moved) launcher.setPointerCapture?.(e.pointerId);
      drag.moved = true; e.preventDefault(); launcher.classList.add('dragging');
      const size = floating.geometry({...viewport(), sizes: view?.settings.layout}).launcher;
      localDock = {...drag.dock, position: floating.positionFromPixels(drag.x + dx, drag.y + dy, viewport(), size)};
      reposition();
    }
    launcher.addEventListener('pointermove', movePointer);
    window.addEventListener('pointermove', movePointer);
    function endDrag(cancel = false) {
      if (!drag) return;
      const ended = drag; drag = null; launcher.classList.remove('dragging');
      if (launcher.hasPointerCapture?.(ended.id)) launcher.releasePointerCapture(ended.id);
      if (ended.moved) {
        suppressClick = true; setTimeout(() => {suppressClick = false;}, 250);
        if (cancel) {localDock = ended.before; reposition();} else saveDock(localDock);
      }
    }
    const releasePointer = e => {if (drag?.id === e.pointerId) endDrag();};
    const cancelPointer = e => {if (drag?.id === e.pointerId) endDrag(true);};
    launcher.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointerup', releasePointer);
    launcher.addEventListener('pointercancel', cancelPointer);
    window.addEventListener('pointercancel', cancelPointer);
    launcher.addEventListener('lostpointercapture', e => {if (e.target === launcher) cancelPointer(e);});
    grip.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) return;
      e.preventDefault(); const g = reposition(), step = e.shiftKey ? 40 : 10;
      saveDock({...dock(), position: e.key === 'Home' ? null : floating.positionFromPixels(
        g.launcher.x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0),
        g.launcher.y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0), viewport(), g.launcher)});
    });
    window.addEventListener('resize', reposition);
    function openSettings(open) {settingsPanel.hidden = !open; gear.setAttribute('aria-expanded', String(open)); if (open) {mini.hidden = true; pill.setAttribute('aria-expanded', 'false'); if (view) controls?.render(view.settings);} reposition();}
    function renderPersistent() {
      if (!view) return;
      const rows = selectPersistent(view);
      persistent.hidden = rows.length === 0;
      root.host.toggleAttribute('data-has-persistent', rows.length > 0);
      if (rows.length) pinnedList.render({...view, waiting: rows}, 'all');
      reposition();
    }
    function showNotice(text) { notice.textContent = text; notice.hidden = !text; settingsNotice.textContent = text; settingsNotice.hidden = !text; }
    function changeTab(next) { tab = next; queue.scrollTop = 0; render(); }
    tabs.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      changeTab(e.key === 'Home' ? 'all' : e.key === 'End' ? 'mine' : tab === 'all' ? 'mine' : 'all');
      (tab === 'all' ? allTab : mineTab).focus();
    });
    root.addEventListener('keydown', e => {
      if (e.key === 'Escape' && drag) {e.preventDefault(); endDrag(true); return;}
      if (e.key === 'Escape' && (!mini.hidden || !settingsPanel.hidden)) { e.preventDefault(); e.stopPropagation(); setOpen(false); openSettings(false); pill.focus(); }
    });
    function render() {
      for (const [node, selected] of [[allTab, tab === 'all'], [mineTab, tab === 'mine']]) {
        node.setAttribute('aria-selected', String(selected)); node.tabIndex = selected ? 0 : -1;
      }
      queue.setAttribute('aria-labelledby', tab === 'all' ? allTab.id : mineTab.id);
      if (!view) return;
      allTab.textContent = `Все · ${view.waiting.length}`;
      mineTab.textContent = `Мои дети ★ · ${view.pinnedChildren?.length ?? view.pinned}`;
      status.className = `status${view.healthy ? '' : ' warn'}`;
      status.textContent = !view.settings.enabled ? '○ Выключен · нажмите «Вкл»' :
        view.healthy ? '● Чат подключён · время обновляется' : '● Нет связи с чатом · проверьте вкладку';
      coverage.textContent = view.unknown ? 'Старые вопросы — после загрузки истории' : 'Напоминание — через 4 минуты';
      hint.textContent = tab === 'mine' ? 'Сначала ожидающие, затем остальные ваши дети' : 'Сначала те, кто ждёт дольше всех';
      if (!mini.hidden) list.render(view, tab);
      controls?.render(view.settings);
    }
    function setOpen(open) {
      mini.hidden = !open; pill.setAttribute('aria-expanded', String(open));
      if (open) { openSettings(false); toast.hidden = true; render(); Promise.resolve(onRefresh?.()).catch(e => showNotice(e.message)); }
      reposition();
    }
    function setView(next) {
      if (view?.accountId && view.accountId !== next.accountId) tab = 'all';
      view = next;
      launcher.hidden = !view.settings.widget;
      restoreLauncher.hidden = !!view.settings.widget;
      restoreLauncher.textContent = '↗ Развернуть помощник';
      restoreLauncher.title = 'Вернуть плашку на сохранённое место';
      if (!view.settings.widget) {setOpen(false); openSettings(false);}
      pill.textContent = !view.settings.enabled ? '⏱ Помощник · выключен' : !view.healthy ?
        '⏱ Помощник · нет связи' : `⏱ Помощник · ждут ${view.waiting.length}`;
      power.disabled = false; power.textContent = view.settings.enabled ? 'Выкл' : 'Вкл';
      power.className = `power${view.settings.enabled ? ' on' : ''}`;
      power.setAttribute('aria-label', view.settings.enabled ? 'Выключить помощника' : 'Включить помощника');
      if (!view.settings.enabled) toast.hidden = true;
      for (const [key, prefix] of [['mini', 'mini'], ['cards', 'cards'], ['toast', 'toast'], ['launcher', 'launcher'], ['settings', 'settings']]) {
        const size = view.settings.layout?.[key];
        if (size) {root.host.style.setProperty(`--${prefix}-w`, `${size.width}px`); root.host.style.setProperty(`--${prefix}-h`, `${size.height}px`);}
      }
      render();
      renderPersistent();
    }
    function showToast(text) {
      if (!view?.settings.enabled || view.powerUntil && Date.now() >= view.powerUntil) return;
      if (!mini.hidden || !settingsPanel.hidden) { showNotice(text); return; }
      toast.textContent = text; toast.hidden = false;
      reposition(); clearTimeout(toastTimeout); toastTimeout = setTimeout(() => { toast.hidden = true; reposition(); }, 12000);
    }
    return {setView, showToast, showNotice, toggle: () => setOpen(mini.hidden),
      tick: () => { if (!mini.hidden) list.tick(); renderPersistent(); }, close: () => {setOpen(false); openSettings(false);}, isOpen: () => !mini.hidden || !settingsPanel.hidden};
  }
  globalThis.SchoolAssistantUI = {selectChats, selectPersistent, duration, createQueue, createMini};
})();
