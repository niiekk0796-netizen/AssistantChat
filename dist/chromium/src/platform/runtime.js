// Chromium adapter: service workers need a separate document for audio playback.
let creatingAudio;
const api = globalThis.browser ?? globalThis.chrome;
async function ensureAudio() {
  if (await api.offscreen.hasDocument()) return;
  creatingAudio ||= api.offscreen.createDocument({url: 'src/audio/offscreen.html',
    reasons: ['AUDIO_PLAYBACK'], justification: 'Звуковой сигнал о сообщении или ожидании ответа.'})
    .finally(() => { creatingAudio = null; });
  await creatingAudio;
}
export async function playAudio(file, volume) {
  await ensureAudio();
  return api.runtime.sendMessage({target: 'audio', file, volume});
}
export async function stopAudio() {
  if (await api.offscreen.hasDocument()) {
    await api.runtime.sendMessage({target: 'audio', stop: true}).catch(() => {});
  }
}
export const notificationOptions = isDue => ({priority: isDue ? 2 : 1, requireInteraction: isDue, silent: true});
