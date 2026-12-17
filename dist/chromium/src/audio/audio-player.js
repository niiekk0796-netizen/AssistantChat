let soundQueue = Promise.resolve();
let generation = 0, activeAudio, finishActive;
export function handleAudio(message) {
  if (message.stop) {
    generation++;
    activeAudio?.pause(); finishActive?.({ok: true, cancelled: true});
    return Promise.resolve({ok: true});
  }
  return new Promise(respond => {
    const allowed = ['message-starred.wav', 'message-other.wav', 'reminder-starred.wav', 'reminder-other.wav'];
    if (!allowed.includes(message.file)) { respond({ok: false, error: 'Неизвестный звук'}); return; }
    const requestedGeneration = generation;
    soundQueue = soundQueue.catch(() => {}).then(() => new Promise(resolve => {
      if (requestedGeneration !== generation) {respond({ok: true, cancelled: true}); resolve(); return;}
      const audio = new Audio((globalThis.browser ?? globalThis.chrome).runtime.getURL(`assets/sounds/${message.file}`));
      activeAudio = audio;
      audio.volume = Math.max(0, Math.min(1, Number(message.volume) || 0));
      let finished = false, timeout;
      const finish = result => { if (!finished) { finished = true; clearTimeout(timeout); activeAudio = null; finishActive = null; respond(result); resolve(); } };
      finishActive = finish;
      audio.onended = () => finish({ok: true});
      audio.onerror = () => finish({ok: false, error: 'Не удалось воспроизвести сигнал'});
      audio.play().catch(e => finish({ok: false, error: e.message}));
      timeout = setTimeout(() => finish({ok: false, error: 'Звук не завершился'}), 7000);
    }));
  });
}
