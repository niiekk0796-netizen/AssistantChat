// Firefox event pages have a DOM, so audio runs directly in the background page.
import {handleAudio} from '../audio/audio-player.js';
export const playAudio = (file, volume) => handleAudio({file, volume});
export const stopAudio = () => handleAudio({stop: true});
export const notificationOptions = () => ({});
