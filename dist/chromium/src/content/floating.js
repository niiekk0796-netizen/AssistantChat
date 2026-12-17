(() => {
  'use strict';
  const DEFAULT_DOCK = {position: null, direction: 'auto', align: 'end', gap: 10};
  const clamp = (n, low, high) => Math.min(Math.max(low, high), Math.max(low, n));
  function normalizeDock(value = {}) {
    const position = value?.position;
    const valid = position && Number.isFinite(Number(position.x)) && Number.isFinite(Number(position.y));
    return {position: valid ? {x: clamp(Number(position.x), 0, 1), y: clamp(Number(position.y), 0, 1)} : null,
      direction: ['auto', 'down', 'up'].includes(value?.direction) ? value.direction : 'auto',
      align: ['start', 'end'].includes(value?.align) ? value.align : 'end',
      gap: Number.isFinite(Number(value?.gap)) ? clamp(Math.round(Number(value.gap)), 4, 48) : 10};
  }
  function positionFromPixels(x, y, viewport, launcher) {
    const margin = 12;
    const travelX = Math.max(0, viewport.width - 2 * margin - launcher.width);
    const travelY = Math.max(0, viewport.height - 2 * margin - launcher.height);
    return {x: travelX ? clamp((x - margin) / travelX, 0, 1) : 0,
      y: travelY ? clamp((y - margin) / travelY, 0, 1) : 0};
  }
  function geometry({width = 1280, height = 800, sizes = {}, dock = {}, hasCards = false, hasToast = false} = {}) {
    width = Math.max(80, width); height = Math.max(80, height);
    dock = normalizeDock(dock);
    const margin = 12;
    const size = (key, w, h) => ({width: Math.min(sizes[key]?.width || w, width - 2 * margin),
      height: Math.min(sizes[key]?.height || h, height - 2 * margin)});
    const launcher = size('launcher', 300, 44);
    const gap = Math.min(dock.gap, Math.max(0, height - 2 * margin - launcher.height));
    let x = dock.position ? margin + dock.position.x * Math.max(0, width - 2 * margin - launcher.width) : width - launcher.width - 22;
    let y = dock.position ? margin + dock.position.y * Math.max(0, height - 2 * margin - launcher.height) : height - launcher.height - 16;
    x = clamp(x, margin, width - margin - launcher.width);
    y = clamp(y, margin, height - margin - launcher.height);
    // Fixed directions reserve some room at the relevant edge, instead of hiding cards offscreen.
    const reserved = Math.min(160, Math.max(0, height - 2 * margin - launcher.height - gap));
    if (dock.direction === 'down') y = Math.min(y, height - margin - launcher.height - gap - reserved);
    if (dock.direction === 'up') y = Math.max(y, margin + gap + reserved);
    y = clamp(y, margin, height - margin - launcher.height);
    launcher.x = x; launcher.y = y;
    const below = Math.max(0, height - margin - y - launcher.height - gap);
    const above = Math.max(0, y - margin - gap);
    const needed = Math.min(240, (sizes.cards?.height || 180) + 16);
    const direction = dock.direction === 'auto' ? (below >= needed || below >= above ? 'down' : 'up') : dock.direction;
    const cardsWidth = size('cards', 340, 180).width, toastWidth = size('toast', 300, 110).width;
    const columnWidth = Math.max(hasCards ? cardsWidth : 0, hasToast ? toastWidth : 0, hasCards || hasToast ? 0 : cardsWidth);
    const alignedX = w => clamp(dock.align === 'start' ? x : x + launcher.width - w, margin, width - margin - w);
    const columnX = alignedX(columnWidth);
    const notifications = {x: columnX, width: columnWidth, maxHeight: direction === 'down' ? below : above,
      edge: direction === 'down' ? 'top' : 'bottom',
      offset: direction === 'down' ? y + launcher.height + gap : height - y + gap,
      align: dock.align, direction};
    const menu = (key, w, h) => {
      const box = size(key, w, h);
      let left = alignedX(box.width);
      if (hasCards || hasToast) {
        if (columnX - gap - box.width >= margin) left = columnX - gap - box.width;
        else if (columnX + columnWidth + gap + box.width <= width - margin) left = columnX + columnWidth + gap;
      }
      return {...box, x: left, y: clamp(direction === 'down' ? y + launcher.height + gap : y - gap - box.height,
        margin, height - margin - box.height)};
    };
    return {launcher, notifications, mini: menu('mini', 370, 520), settings: menu('settings', 400, 560),
      position: positionFromPixels(x, y, {width, height}, launcher)};
  }
  globalThis.SchoolAssistantFloating = {DEFAULT_DOCK, normalizeDock, positionFromPixels, geometry};
})();
