const api = globalThis.browser ?? globalThis.chrome;
let view, currentTab = 'all', currentAccount = new URLSearchParams(location.search).get('account') || '';
const $ = id => document.getElementById(id);
async function request(message) {
  const result = await api.runtime.sendMessage({...message, accountId: currentAccount});
  if (result?.error) throw new Error(result.error);
  return result;
}
function error(text) { $('error').hidden = !text; $('error').textContent = text || ''; }
async function control(message) {
  const result = await request(message); if (result?.view) render(result.view); return result;
}
const controls = SchoolAssistantSettings.create($('settings-controls'), {
  onSchedule: settings => control({type: 'SET_SCHEDULE', ...settings}),
  onLayout: layout => control({type: 'SET_LAYOUT', layout}),
  onDock: dock => control({type: 'SET_DOCK', dock})
});
$('toggle-widget').addEventListener('click', () => control({type: 'SET_WIDGET', visible: !view?.settings.widget}).catch(e => error(e.message)));
$('open-settings').addEventListener('click', () => {$('popup-settings').hidden = !$('popup-settings').hidden;});
$('close-settings').addEventListener('click', () => {$('popup-settings').hidden = true;});
$('popup-power').addEventListener('click', async () => {
  if (!view) return;
  $('popup-power').disabled = true;
  try {await control({type: 'SET_POWER', enabled: !view.settings.enabled}); error('');}
  catch (e) {error(e.message);} finally {$('popup-power').disabled = false;}
});
const queue = SchoolAssistantUI.createQueue($('queue'), {
  onOpen: chatId => request({type: 'OPEN_CHAT', chatId}).catch(e => error(e.message)),
  onDefer: chatId => control({type: 'DEFER_CHAT', chatId}).catch(e => error(e.message)),
  onHide: chatId => control({type: 'HIDE_CHAT', chatId}).catch(e => error(e.message))
});
function renderTabs() {
  for (const [id, tab] of [['tab-all', 'all'], ['tab-mine', 'mine']]) {
    $(id).setAttribute('aria-selected', String(currentTab === tab));
    $(id).tabIndex = currentTab === tab ? 0 : -1;
  }
  $('queue').setAttribute('aria-labelledby', currentTab === 'all' ? 'tab-all' : 'tab-mine');
  $('tab-all').textContent = `Все · ${view.waiting.length}`;
  $('tab-mine').textContent = `Мои дети ★ · ${view.pinnedChildren?.length ?? view.pinned}`;
  $('queue-hint').textContent = currentTab === 'all' ? 'Сначала те, кто ждёт дольше всех' : 'Сначала ожидающие, затем остальные ваши дети';
  queue.render(view, currentTab);
}
for (const [id, tab] of [['tab-all', 'all'], ['tab-mine', 'mine']]) {
  $(id).addEventListener('click', () => { currentTab = tab; $('queue').scrollTop = 0; if (view) renderTabs(); });
  $(id).addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    currentTab = e.key === 'Home' ? 'all' : e.key === 'End' ? 'mine' : currentTab === 'all' ? 'mine' : 'all';
    $('queue').scrollTop = 0; if (view) renderTabs();
    $(currentTab === 'all' ? 'tab-all' : 'tab-mine').focus();
  });
}
function render(next) {
  if (view?.accountId && view.accountId !== next.accountId) currentTab = 'all';
  view = next; currentAccount = next.accountId;
  const now = Date.now(), due = view.waiting.filter(c => now - c.firstIn >= (c.warningMs || view.warningMs)).length;
  $('waiting-count').textContent = view.waiting.length;
  $('overdue-count').textContent = due;
  $('pinned-count').textContent = view.pinned;
  $('status').className = `status${!view.healthy ? ' warn' : ''}`;
  $('status').textContent = !view.settings.enabled ? '○ Выключен · нажмите «Вкл»' :
    view.healthy ? '● Чат подключён · наблюдение работает' :
    '● Нет связи с чатом · проверьте вкладку Школково';
  renderTabs();
  $('popup-power').textContent = view.settings.enabled ? 'Выкл' : 'Вкл';
  $('toggle-widget').textContent = view.settings.widget ? 'Скрыть плашку' : 'Показать плашку';
  $('power-summary').textContent = view.settings.enabled && view.powerUntil ?
    `Автовыключение в ${new Date(view.powerUntil).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'})} по времени компьютера.` :
    view.settings.scheduleEnabled ? `Часы работы: ${view.settings.workStart}–${view.settings.workEnd}. Включение только по кнопке.` : 'При запуске браузера помощник выключен. Включение только по кнопке.';
  controls.render(view.settings);
  $('coverage').textContent = `В списке сайта: ${view.total} чатов. ` + (view.unknown ?
    `Для ${view.unknown} чатов история ещё не загружена: старые вопросы появятся после открытия этих чатов. Все новые сообщения отслеживаются автоматически.` :
    'Прочтение не сбрасывает таймер. Он останавливается после подтверждённого исходящего ответа.');
  for (const k of ['sound', 'notifications', 'repeat', 'widget']) $(k).checked = view.settings[k];
  if (document.activeElement !== $('volume')) $('volume').value = Math.round(view.settings.volume * 100);
}
async function refresh() {
  try {
    const result = await request({type: 'GET_VIEW'}); render(result.view);
    $('grant-site-access').hidden = result.hasSitePermission !== false;
    const issues = Object.values(result.diagnostics || {}).filter(Boolean);
    error(issues.join('\n'));
  } catch (e) { error(e.message); }
}
for (const k of ['sound', 'notifications', 'repeat', 'widget', 'volume']) {
  $(k).addEventListener('change', async () => {
    const value = k === 'volume' ? Number($(k).value) / 100 : $(k).checked;
    try { const result = await request({type: 'SET_SETTINGS', settings: {[k]: value}}); render(result.view); }
    catch (e) { error(e.message); }
  });
}
document.querySelectorAll('[data-sound]').forEach(button => button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const result = await request({type: 'TEST_SOUND', file: button.dataset.sound});
    error(Object.values(result.diagnostics || {}).filter(Boolean).join('\n'));
  } catch (e) { error(e.message); }
  finally { button.disabled = false; }
}));
api.runtime.onMessage.addListener(message => {
  if (message.type === 'VIEW' && (!currentAccount || message.view.accountId === currentAccount)) render(message.view);
});
$('grant-site-access').addEventListener('click', async () => {
  try {
    const granted = await api.permissions.request({origins: ['https://1.shkolkovo.online/*']});
    if (granted) {
      $('grant-site-access').hidden = true;
      error('Доступ разрешён. Обновите вкладку чата (Ctrl+Shift+R).');
    }
  } catch (e) { error(e.message); }
});
refresh();
setInterval(() => {
  if (view?.settings.enabled && view.powerUntil && Date.now() >= view.powerUntil) {
    render({...view, settings: {...view.settings, enabled: false}, waiting: [], powerUntil: null});
    control({type: 'SET_POWER', enabled: false}).catch(() => {});
  }
  queue.tick();
  if (view) $('overdue-count').textContent = view.waiting.filter(c => Date.now() - c.firstIn >= (c.warningMs || view.warningMs)).length;
}, 1000);
setInterval(refresh, 10000);
