import {handleAudio} from './audio-player.js';

(globalThis.browser ?? globalThis.chrome).runtime.onMessage.addListener((message, sender, respond) => {
  if (message.target !== 'audio') return;
  handleAudio(message).then(respond, error => respond({ok: false, error: error.message}));
  return true;
});
