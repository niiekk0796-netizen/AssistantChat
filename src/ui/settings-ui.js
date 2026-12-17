(() => {
  'use strict';
  const defaults = {mini: {width: 370, height: 520}, cards: {width: 340, height: 180},
    toast: {width: 300, height: 110}, launcher: {width: 300, height: 44}, settings: {width: 400, height: 560}};
  const rows = [['mini', 'Мини-окно со списком', 280, 700, 300, 850],
    ['cards', 'Карточки детей', 240, 650, 140, 450], ['toast', 'Новые сообщения', 240, 650, 80, 350],
    ['launcher', 'Плашка с кнопками', 240, 550, 38, 90], ['settings', 'Окно настроек', 320, 720, 360, 850]];
  function node(tag, text) {const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n;}
  function field(type, label) {const n = node('input'); n.type = type; n.setAttribute('aria-label', label); return n;}
  function create(container, {onSchedule, onLayout, onDock} = {}) {
    container.classList.add('assistant-controls');
    const style = node('style'); style.textContent = `.assistant-controls{font:13px/1.5 'Segoe UI',system-ui,sans-serif;color:#30283b}
      .assistant-controls form{padding:14px 0;border-bottom:1px solid #e0d9e7}.assistant-controls h3{margin:0 0 10px;font-size:15px}
      .assistant-controls label{display:flex;align-items:center;gap:8px}.assistant-controls input{font:inherit;min-width:0;border:1px solid #cdc2da;border-radius:7px;padding:7px;background:white;color:#352644}
      .assistant-controls input[type=checkbox]{accent-color:#785498}.assistant-controls select{font:inherit;width:100%;padding:7px;border:1px solid #cdc2da;border-radius:7px;background:white;color:#352644}.assistant-controls .dock-field{display:block;margin:10px 0}.assistant-controls .dock-field span{display:block;margin-bottom:4px}.assistant-controls button{font:inherit;border:1px solid #cfc2dd;border-radius:8px;padding:8px 10px;background:#655080;color:white;cursor:pointer}
      .assistant-controls .times{display:flex;gap:10px;align-items:center;margin:10px 0}.assistant-controls .times label{flex:1;flex-direction:column;align-items:flex-start}.assistant-controls input[type=time]{width:100%}
      .assistant-controls p{font-size:11px;color:#81738c;margin:8px 0}.assistant-controls .sizes{display:grid;grid-template-columns:1fr 72px 72px;gap:8px;align-items:center;margin:12px 0}
      .assistant-controls .sizes input{width:72px}.assistant-controls .size-head{font-size:10px;color:#81738c}.assistant-controls .save-row{display:flex;gap:8px;flex-wrap:wrap}
      .assistant-controls .save-message{color:#943b31;white-space:pre-line}.assistant-controls button:focus-visible,.assistant-controls input:focus-visible{outline:2px solid #9472ba;outline-offset:2px}`;
    const schedule = node('form'); schedule.className = 'schedule-form';
    schedule.append(node('h3', 'Часы работы'));
    const enabled = field('checkbox', 'Ограничивать часы работы'), enabledLabel = node('label');
    enabledLabel.append(enabled, node('span', 'Ограничивать часы работы'));
    const start = field('time', 'Начало работы'), end = field('time', 'Конец работы');
    start.required = true; end.required = true;
    const times = node('div'); times.className = 'times';
    for (const [input, text] of [[start, 'С'], [end, 'До']]) {const label = node('label'); label.append(node('span', text), input); times.append(label);}
    const saveSchedule = node('button', 'Сохранить часы'); saveSchedule.type = 'submit';
    const scheduleNote = node('p', 'Время по компьютеру. Включение только по кнопке. По окончании интервала — автоматическое выключение. Поддерживается переход через полночь.');
    const scheduleMessage = node('p'); scheduleMessage.className = 'save-message';
    schedule.append(enabledLabel, times, scheduleNote, saveSchedule, scheduleMessage);
    const layout = node('form'); layout.className = 'layout-form'; layout.append(node('h3', 'Размеры элементов'));
    const grid = node('div'); grid.className = 'sizes';
    for (const text of ['Элемент', 'Ширина, px', 'Высота, px']) {const n = node('span', text); n.className = 'size-head'; grid.append(n);}
    const inputs = {};
    for (const [key, title, minW, maxW, minH, maxH] of rows) {
      const width = field('number', `${title}: ширина`), height = field('number', `${title}: высота`);
      Object.assign(width, {min: String(minW), max: String(maxW), step: '1', required: true});
      Object.assign(height, {min: String(minH), max: String(maxH), step: '1', required: true});
      inputs[key] = {width, height}; grid.append(node('span', title), width, height);
    }
    const saves = node('div'); saves.className = 'save-row';
    const saveLayout = node('button', 'Сохранить размеры'); saveLayout.type = 'submit';
    const resetLayout = node('button', 'По умолчанию'); resetLayout.type = 'button'; saves.append(saveLayout, resetLayout);
    const layoutMessage = node('p'); layoutMessage.className = 'save-message';
    layout.append(grid, node('p', 'Высота карточек и уведомлений задаёт минимальный размер: длинные имена остаются видимыми. На маленьком экране окна ограничиваются его размером.'), saves, layoutMessage);
    const dock = node('form'); dock.className = 'dock-form'; dock.append(node('h3', 'Расположение плашки и карточек'));
    function select(label, options) {
      const input = node('select'); input.setAttribute('aria-label', label);
      for (const [value, text] of options) {const option = node('option', text); option.value = value; input.append(option);}
      const row = node('label'); row.className = 'dock-field'; row.append(node('span', label), input); dock.append(row); return input;
    }
    const direction = select('Карточки относительно плашки', [['auto', 'Авто — вниз, если хватает места'], ['down', 'Всегда вниз'], ['up', 'Всегда вверх']]);
    const align = select('Выравнивание карточек', [['start', 'По левому краю плашки'], ['end', 'По правому краю плашки']]);
    const gap = field('number', 'Расстояние от плашки, px'); Object.assign(gap, {min:'4', max:'48', step:'1', required:true});
    const gapRow = node('label'); gapRow.className = 'dock-field'; gapRow.append(node('span', 'Расстояние от плашки, px'), gap); dock.append(gapRow);
    const saveDock = node('button', 'Сохранить расположение'); saveDock.type = 'submit';
    const resetDock = node('button', 'Вернуть плашку на место'); resetDock.type = 'button';
    const dockButtons = node('div'); dockButtons.className = 'save-row'; dockButtons.append(saveDock, resetDock);
    const dockMessage = node('p'); dockMessage.className = 'save-message';
    dock.append(node('p', 'Перетаскивайте плашку за ⠿ или за надпись «Помощник». Положение сохраняется. В авторежиме у нижнего края карточки идут вверх. В фиксированном направлении у края оставляется место для карточек. Длинный список прокручивается.'), dockButtons, dockMessage);
    container.append(style, dock, schedule, layout);
    let dirtySchedule = false, dirtyLayout = false, dirtyDock = false, current = {};
    schedule.addEventListener('input', () => {dirtySchedule = true; scheduleMessage.textContent = '';});
    schedule.addEventListener('change', () => {dirtySchedule = true;});
    layout.addEventListener('input', () => {dirtyLayout = true; layoutMessage.textContent = '';});
    dock.addEventListener('input', () => {dirtyDock = true; dockMessage.textContent = '';});
    dock.addEventListener('change', () => {dirtyDock = true; dockMessage.textContent = '';});
    function render(settings) {
      current = settings;
      if (!dirtySchedule) {enabled.checked = settings.scheduleEnabled === true; start.value = settings.workStart || '14:00'; end.value = settings.workEnd || '17:00';}
      if (!dirtyLayout) for (const [key, pair] of Object.entries(inputs)) {
        pair.width.value = settings.layout?.[key]?.width ?? defaults[key].width;
        pair.height.value = settings.layout?.[key]?.height ?? defaults[key].height;
      }
      if (!dirtyDock) {
        const value = settings.dock || {direction:'auto', align:'end', gap:10};
        const selectedDirection = [...direction.children].find(option => option.value === value.direction);
        const selectedAlign = [...align.children].find(option => option.value === value.align);
        if (selectedDirection) selectedDirection.selected = true;
        if (selectedAlign) selectedAlign.selected = true;
        gap.value = value.gap ?? 10;
      }
    }
    schedule.addEventListener('submit', async event => {
      event.preventDefault(); saveSchedule.disabled = true;
      try {
        const result = await onSchedule({scheduleEnabled: enabled.checked, workStart: start.value, workEnd: end.value});
        dirtySchedule = false; render(result?.view?.settings || current); scheduleMessage.textContent = 'Часы сохранены.';
      } catch (e) {scheduleMessage.textContent = e.message;} finally {saveSchedule.disabled = false;}
    });
    async function saveSizes(value) {
      saveLayout.disabled = true; resetLayout.disabled = true;
      try {const result = await onLayout(value); dirtyLayout = false; render(result?.view?.settings || current); layoutMessage.textContent = 'Размеры сохранены.';}
      catch (e) {layoutMessage.textContent = e.message;} finally {saveLayout.disabled = false; resetLayout.disabled = false;}
    }
    layout.addEventListener('submit', event => {event.preventDefault(); saveSizes(Object.fromEntries(Object.entries(inputs).map(([key, pair]) =>
      [key, {width: Number(pair.width.value), height: Number(pair.height.value)}])));});
    resetLayout.addEventListener('click', () => saveSizes({}));
    async function savePlacement(value) {
      saveDock.disabled = true; resetDock.disabled = true;
      try {const result = await onDock(value); dirtyDock = false; render(result?.view?.settings || current); dockMessage.textContent = 'Расположение сохранено.';}
      catch (e) {dockMessage.textContent = e.message;} finally {saveDock.disabled = false; resetDock.disabled = false;}
    }
    dock.addEventListener('submit', event => {event.preventDefault(); savePlacement({...current.dock,
      direction: direction.value, align: align.value, gap: Number(gap.value)});});
    resetDock.addEventListener('click', () => savePlacement({...current.dock, position: null, direction:'auto'}));
    return {render};
  }
  globalThis.SchoolAssistantSettings = {create};
})();
