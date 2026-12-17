import '../content/floating.js';
export const DEFAULT_DOCK = globalThis.SchoolAssistantFloating.DEFAULT_DOCK;
export const normalizeDock = value => globalThis.SchoolAssistantFloating.normalizeDock(value);
export const DEFAULT_LAYOUT = {
  mini: {width: 370, height: 520}, cards: {width: 340, height: 180},
  toast: {width: 300, height: 110}, launcher: {width: 300, height: 44}, settings: {width: 400, height: 560}
};
export const LAYOUT_LIMITS = {
  mini: [280, 700, 300, 850], cards: [240, 650, 140, 450],
  toast: [240, 650, 80, 350], launcher: [240, 550, 38, 90], settings: [320, 720, 360, 850]
};
export function normalizeLayout(value = {}) {
  return Object.fromEntries(Object.entries(DEFAULT_LAYOUT).map(([key, defaults]) => {
    const [minW, maxW, minH, maxH] = LAYOUT_LIMITS[key];
    const w = Number(value[key]?.width), h = Number(value[key]?.height);
    return [key, {width: Number.isFinite(w) ? Math.min(maxW, Math.max(minW, Math.round(w))) : defaults.width,
      height: Number.isFinite(h) ? Math.min(maxH, Math.max(minH, Math.round(h))) : defaults.height}];
  }));
}
export function parseTime(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')) throw new Error('Укажите время в формате ЧЧ:ММ.');
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}
export function workWindow(settings, now = Date.now()) {
  if (!settings.scheduleEnabled) return {inside: true, until: null};
  const start = parseTime(settings.workStart), end = parseTime(settings.workEnd);
  if (start === end) throw new Error('Начало и конец должны различаться. Для работы без ограничения отключите часы работы.');
  const date = new Date(now), minute = date.getHours() * 60 + date.getMinutes();
  const inside = start < end ? minute >= start && minute < end : minute >= start || minute < end;
  if (!inside) return {inside: false, until: null};
  const until = new Date(now);
  until.setHours(Math.floor(end / 60), end % 60, 0, 0);
  if (start > end && minute >= start) until.setDate(until.getDate() + 1);
  return {inside: true, until: until.getTime()};
}
