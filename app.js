import { initAudio } from "audio";
import { VADPitch } from "vad";
import { GameMaster } from "gm";

// Web Speech API wrapper (continuous)
class Listener {
  constructor(onTextFinal) {
    this.onTextFinal = onTextFinal;
    this.rec = null;
    this.active = false;
    this.isRunning = false; // add
    this.isStarting = false; // add
  }
  start() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) throw new Error("SpeechRecognition not supported in this browser.");
    if (this.isRunning || this.isStarting) return; // guard duplicate starts
    if (!this.rec) { // create once and reuse
      this.rec = new SR();
      this.rec.lang = "en-US";
      this.rec.interimResults = true;
      this.rec.continuous = true;

      let interim = "";
      this.rec.onresult = (e) => {
        let finalText = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) {
            finalText += res[0].transcript;
          } else {
            interim = res[0].transcript;
            updateTranscript(interim, false);
          }
        }
        if (finalText) {
          updateTranscript(finalText, true);
          this.onTextFinal?.(finalText);
        }
      };
      this.rec.onstart = () => { this.isStarting = false; this.isRunning = true; }; // set flags
      this.rec.onend = () => {
        this.isRunning = false; this.isStarting = false; // reset flags
        // Auto-restart to stay hands-free
        if (this.active) {
          setTimeout(() => this.start(), 150);
        }
      };
      this.rec.onerror = () => { this.isRunning = false; this.isStarting = false; }; // reset on error
    }
    this.active = true;
    try { this.isStarting = true; this.rec.start(); } catch (e) { this.isStarting = false; }
  }
  stop() {
    this.active = false;
    if (this.rec) {
      try { this.rec.stop(); } catch (e) {}
    }
    this.isRunning = false;
    this.isStarting = false;
  }
}

// UI elements
const els = {
  startBtn: document.getElementById("startBtn"),
  status: document.getElementById("status"),
  prompt: document.getElementById("prompt"),
  playersList: document.getElementById("playersList"),
  transcript: document.getElementById("transcript"),
  meter: document.getElementById("meter"),
};

let lastSegmentPitch = null;
let currentSegmentActive = false;
let gm, listener, vad;

// Initialize everything on start
els.startBtn.addEventListener("click", async () => {
  try {
    els.startBtn.disabled = true;
    els.status.textContent = "Initializing audio…";
    await initAudio();

    gm = new GameMaster({
      onPrompt: (t) => { els.prompt.textContent = t; },
      onPlayersUpdate: (players) => renderPlayers(players),
      onLog: (line) => appendLog(line),
    });

    listener = new Listener(async (finalText) => {
      // Use the last measured segment pitch for this utterance
      await gm.handleUtterance({ text: finalText, pitchHz: lastSegmentPitch });
    });

    vad = new VADPitch(({ pitchHz }) => {
      lastSegmentPitch = pitchHz || null;
      currentSegmentActive = false;
    });
    vad.attachMeter(els.meter);
    vad.start();

    // Half-duplex control: pause listening while TTS speaks
    window.addEventListener("tts-start", () => {
      els.status.textContent = "Speaking…";
      listener.stop();
      vad.pause();
    });
    window.addEventListener("tts-end", () => {
      setTimeout(() => {
        vad.resume();
        listener.start();
        els.status.textContent = "Listening…";
      }, 300);
    });

    listener.start();
    els.status.textContent = "Listening…";
    appendLog("System ready. Listening...");
    await gm.start();
  } catch (e) {
    console.error(e);
    els.status.textContent = e.message || "Initialization error.";
    els.startBtn.disabled = false;
  }
});

function renderPlayers(players) {
  els.playersList.innerHTML = "";
  players.forEach(p => {
    const li = document.createElement("li");
    const name = document.createElement("div");
    name.textContent = p.name || `Player ${p.id}`;
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = p.pitchHzAvg ? `${Math.round(p.pitchHzAvg)} Hz` : "— Hz";
    const concept = document.createElement("div");
    concept.style.color = "var(--muted)";
    concept.style.fontSize = "13px";
    concept.textContent = p.concept || "Awaiting concept…";

    li.appendChild(badge);
    li.appendChild(name);
    li.appendChild(concept);
    els.playersList.appendChild(li);
  });
}

function appendLog(text) {
  const p = document.createElement("div");
  p.textContent = text;
  els.transcript.appendChild(p);
  els.transcript.scrollTop = els.transcript.scrollHeight;
}

function updateTranscript(text, isFinal) {
  if (isFinal) {
    appendLog(text);
  } else {
    // Show interim inline
    const last = els.transcript.lastElementChild;
    if (last && last.dataset && last.dataset.interim === "1") {
      last.textContent = text;
    } else {
      const p = document.createElement("div");
      p.dataset.interim = "1";
      p.style.color = "var(--muted)";
      p.textContent = text;
      els.transcript.appendChild(p);
    }
  }
}