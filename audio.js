// Audio utilities: TTS and shared audio context
export const audio = {
  ctx: null,
  stream: null,
  analyser: null,
  source: null,
  speaking: false,
};

export async function initAudio() {
  if (!audio.ctx) audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.ctx.state === "suspended") await audio.ctx.resume();

  if (!audio.stream) audio.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  if (!audio.source) audio.source = audio.ctx.createMediaStreamSource(audio.stream);
  if (!audio.analyser) {
    audio.analyser = audio.ctx.createAnalyser();
    audio.analyser.fftSize = 2048;
    audio.source.connect(audio.analyser);
  }
  return audio;
}

export function speak(text, opts = {}) {
  return new Promise(resolve => {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = opts.lang || "en-US";
    utter.rate = opts.rate ?? 1.02;
    utter.pitch = opts.pitch ?? 1.0;
    utter.volume = 1.0;

    // Choose a more natural voice if available
    const voices = speechSynthesis.getVoices();
    const prefer = voices.find(v => /Google US English|Samantha|Daniel|Victoria|English \(United States\)/i.test(v.name)) || voices.find(v => /en/i.test(v.lang));
    if (prefer) utter.voice = prefer;

    utter.onend = () => {
      audio.speaking = false;
      window.dispatchEvent(new CustomEvent("tts-end"));
      resolve();
    };
    speechSynthesis.cancel(); // ensure no overlap
    audio.speaking = true;
    window.dispatchEvent(new CustomEvent("tts-start"));
    speechSynthesis.speak(utter);
  });
}