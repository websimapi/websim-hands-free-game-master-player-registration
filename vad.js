// Voice Activity Detection + Pitch Estimation (autocorrelation)
import { audio } from "audio";

export class VADPitch {
  constructor(onSegment) {
    this.onSegment = onSegment; // callback({ samples, pitchHz, rms, startedAt, endedAt })
    this.running = false;
    this.buffer = new Float32Array(0);
    this.rmsHist = [];
    this.active = false;
    this.segment = [];
    this.startedAt = 0;
    this.canvas = null;
    this.meterCtx = null;
    this.meterData = new Uint8Array(0);
    this.paused = false;
  }

  attachMeter(canvas) {
    this.canvas = canvas;
    this.meterCtx = canvas.getContext("2d");
    this.meterData = new Uint8Array(audio.analyser.frequencyBinCount);
  }

  start() {
    this.running = true;
    this.loop();
  }
  stop() {
    this.running = false;
  }

  loop = () => {
    if (!this.running) return;
    // Get time-domain data
    const timeSize = audio.analyser.fftSize;
    const td = new Float32Array(timeSize);
    audio.analyser.getFloatTimeDomainData(td);

    // Compute RMS
    let sum = 0;
    for (let i = 0; i < td.length; i++) sum += td[i] * td[i];
    const rms = Math.sqrt(sum / td.length);

    // Adaptive thresholding
    this.rmsHist.push(rms);
    if (this.rmsHist.length > 60) this.rmsHist.shift();
    const noiseFloor = this.rmsHist.reduce((a, b) => a + b, 0) / this.rmsHist.length;
    const threshold = Math.max(noiseFloor * 2.2, 0.015);

    const now = performance.now();
    const voiced = rms > threshold;

    if (voiced && !this.active) {
      this.active = true;
      this.segment = [];
      this.startedAt = now;
    }
    if (this.active) {
      this.segment.push(...td);
      // If silence detected for a short duration, close segment
      if (!voiced && (now - this.startedAt > 250)) {
        const samples = new Float32Array(this.segment);
        const pitchHz = estimatePitch(samples, audio.ctx.sampleRate);
        const endedAt = now;
        this.onSegment?.({ samples, pitchHz, rms, startedAt: this.startedAt, endedAt });
        this.active = false;
        this.segment = [];
      }
    }

    // Draw meter
    if (this.meterCtx) {
      audio.analyser.getByteFrequencyData(this.meterData);
      const ctx = this.meterCtx;
      const w = this.canvas.width, h = this.canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#e5e7eb";
      ctx.fillRect(0, 0, w, h);
      const level = Math.min(1, rms / 0.1);
      const barW = w * level;
      ctx.fillStyle = "#111827";
      ctx.fillRect(0, 0, barW, h);
    }

    if (this.paused) {
      return requestAnimationFrame(this.loop);
    }

    requestAnimationFrame(this.loop);
  }

  pause() { this.paused = true; this.active = false; this.segment = []; }
  resume() { this.paused = false; }
}

// Simple autocorrelation pitch estimator
function estimatePitch(samples, sampleRate) {
  // High-pass filter (simple DC removal)
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    samples[i] = cur - prev * 0.97;
    prev = cur;
  }

  const size = Math.min(2048, samples.length);
  const buf = samples.subarray(0, size);

  // Autocorrelation
  const corr = new Float32Array(size);
  for (let lag = 0; lag < size; lag++) {
    let sum = 0;
    for (let i = 0; i < size - lag; i++) sum += buf[i] * buf[i + lag];
    corr[lag] = sum;
  }

  // Find peak after a minimum lag (80Hz ≈ 12.5ms)
  const minLag = Math.floor(sampleRate / 500); // 500 Hz max
  const maxLag = Math.floor(sampleRate / 70);  // 70 Hz min
  let peakLag = -1, peakVal = 0;
  for (let lag = minLag; lag <= Math.min(maxLag, corr.length - 1); lag++) {
    if (corr[lag] > peakVal) {
      peakVal = corr[lag];
      peakLag = lag;
    }
  }
  if (peakLag <= 0) return null;

  // Quadratic interpolation for better precision
  const y1 = corr[peakLag - 1] || 0;
  const y2 = corr[peakLag];
  const y3 = corr[peakLag + 1] || 0;
  const denom = (y1 - 2 * y2 + y3);
  const shift = denom !== 0 ? 0.5 * (y1 - y3) / denom : 0;
  const trueLag = peakLag + shift;

  const freq = sampleRate / trueLag;
  if (freq < 60 || freq > 400) return null; // typical speech F0
  return freq;
}