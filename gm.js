// Game Master logic for registration phase
import { speak } from "audio";

export class GameMaster {
  constructor({ onPrompt, onPlayersUpdate, onLog }) {
    this.onPrompt = onPrompt;
    this.onPlayersUpdate = onPlayersUpdate;
    this.onLog = onLog;
    this.players = []; // { id, pitchHzAvg, pitchSamples, name, concept }
    this.state = "idle"; // idle | registering | done
    this.nextId = 1;
  }

  async start() {
    this.state = "registering";
    await this.say("Welcome, adventurers. I will register your party, hands free.", 1.02);
    await this.say("When you hear the chime, one player at a time, say your name and a brief character concept. For example: I am Mira, a clever rogue from the shadows.", 1.0);
    await this.promptNext();
  }

  async promptNext() {
    if (this.state !== "registering") return;
    const remaining = this.players.length;
    const msg = remaining === 0
      ? "First player, please introduce yourself."
      : "Next player, please introduce yourself. Or say: All players are registered.";
    this.onPrompt?.(msg);
    await this.say(msg, 1.03);
  }

  async say(text, rate = 1.02) {
    this.onPrompt?.(text);
    await speak(text, { rate });
  }

  // Handle a recognized utterance with measured pitch
  async handleUtterance({ text, pitchHz }) {
    this.onLog?.(text);
    if (this.state !== "registering") return;

    if (isDonePhrase(text)) {
      this.state = "done";
      await this.summarize();
      return;
    }

    // Identify speaker by pitch
    const speaker = this.identifySpeaker(pitchHz);

    // Parse name and concept
    const { name, concept } = parseCharacter(text);

    if (name || concept) {
      if (!speaker.name && name) speaker.name = name;
      if (concept) speaker.concept = concept;
      await this.say(`Noted. ${speaker.name ? speaker.name + "," : "Player,"} ${speaker.concept ? speaker.concept : "character profile received."}`);
      this.onPlayersUpdate?.(this.players);
      await this.promptNext();
    } else {
      await this.say("Please include your name and a brief concept, for example: I am Lio, a scholar wizard who loves old ruins.");
    }
  }

  identifySpeaker(pitchHz) {
    // Tolerate null pitch; place in temp bucket
    const f0 = pitchHz || null;

    // Find nearest by absolute difference within tolerance
    const tol = 20; // Hz
    let best = null, bestDiff = Infinity;
    for (const p of this.players) {
      if (p.pitchHzAvg) {
        const diff = f0 ? Math.abs(p.pitchHzAvg - f0) : 9999;
        if (diff < bestDiff) { best = p; bestDiff = diff; }
      }
    }
    if (best && bestDiff <= tol) {
      // update average
      if (f0) {
        best.pitchSamples.push(f0);
        best.pitchHzAvg = avg(best.pitchSamples);
      }
      return best;
    }

    // Else create a new player
    const id = this.nextId++;
    const pl = {
      id,
      pitchHzAvg: f0 || null,
      pitchSamples: f0 ? [f0] : [],
      name: "",
      concept: ""
    };
    this.players.push(pl);
    this.onPlayersUpdate?.(this.players);
    return pl;
  }

  async summarize() {
    if (this.players.length === 0) {
      await this.say("No players registered. If you wish to begin again, reload the page.");
      return;
    }
    const lines = this.players.map(p => {
      const name = p.name || `Player ${p.id}`;
      const concept = p.concept || "no concept provided";
      return `${name}: ${concept}.`;
    }).join(" ");
    await this.say("Registration complete. Party roster follows.");
    await this.say(lines, 1.0);
    await this.say("Say begin adventure to continue, or reload to start over.");
    this.state = "done";
    this.onPrompt?.("Registration complete.");
  }
}

function avg(arr) { return arr.reduce((a, b) => a + b, 0) / arr.length; }

function isDonePhrase(text) {
  const t = text.toLowerCase();
  return /all players are registered|that's everyone|thats everyone|we're ready|were ready|everyone's here|everyone is here|we are ready/.test(t);
}

function parseCharacter(text) {
  // Heuristic parsing for name + concept
  // Patterns: "I am NAME, ...", "I'm NAME ...", "My name is NAME ...", "This is NAME ..."
  const t = text.trim();
  const lower = t.toLowerCase();

  let name = "";
  let concept = "";

  const patterns = [
    /(i am|i'm|im|my name is|this is)\s+([a-z][a-z' -]{1,30})([,.-]|)(.*)$/i,
  ];

  for (const p of patterns) {
    const m = t.match(p);
    if (m) {
      name = (m[2] || "").trim().replace(/^[^a-zA-Z]+|[^a-zA-Z'-\s]+$/g, "");
      concept = (m[4] || "").trim();
      break;
    }
  }

  // If no pattern match, try "NAME, a/an/the ..."
  if (!name) {
    const m2 = t.match(/^([A-Z][a-zA-Z'-]{1,30})\b[, ](.*)$/);
    if (m2) {
      name = m2[1];
      concept = (m2[2] || "").trim();
    }
  }

  // Cleanup concept
  concept = concept.replace(/^(,|\.\s*)/, "").trim();
  return { name, concept };
}

