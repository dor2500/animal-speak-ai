import type { AcousticFeatures, SamplePreset } from '../types';

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'dog-alert',
    animal: 'dog',
    label: 'נביחת התרעה חדה',
    sublabel: '2-3 נביחות תקיפות',
    context: 'door',
  },
  {
    id: 'dog-happy',
    animal: 'dog',
    label: 'נביחת שמחה והתרגשות',
    sublabel: 'טון גבוה וקצב מהיר',
    context: 'play',
  },
  {
    id: 'dog-whine',
    animal: 'dog',
    label: 'יבבת בקשה / תשומת לב',
    sublabel: 'צליל מתמשך ועולה',
    context: 'food',
  },
  {
    id: 'dog-growl',
    animal: 'dog',
    label: 'נהמה נמוכה ואזהרה',
    sublabel: 'תדר נמוך וממושך',
    context: 'outside',
  },
  {
    id: 'cat-meow',
    animal: 'cat',
    label: 'יללת בקשה מתמשכת',
    sublabel: 'מיאו עולה ויורד',
    context: 'food',
  },
  {
    id: 'bird-chirp',
    animal: 'bird',
    label: 'ציוץ סקרן וקצבי',
    sublabel: 'שריקות קצרות וגבוהות',
    context: 'general',
  },
];

/**
 * Decodes an audio Blob and extracts real acoustic features using Web Audio API.
 */
export async function analyzeAudioBlob(blob: Blob): Promise<AcousticFeatures> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const durationMs = Math.round(audioBuffer.duration * 1000);

    // 1. RMS Energy & Peak Amplitude
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < channelData.length; i++) {
      const abs = Math.abs(channelData[i]);
      if (abs > peak) peak = abs;
      sumSq += channelData[i] * channelData[i];
    }
    const rmsEnergy = Math.min(1, Math.sqrt(sumSq / Math.max(1, channelData.length)) * 2.5);

    // 2. Burst detection (envelope over 25ms windows)
    const winSize = Math.max(1, Math.floor(sampleRate * 0.025));
    const envelopes: number[] = [];
    for (let i = 0; i < channelData.length; i += winSize) {
      let winSum = 0;
      const end = Math.min(channelData.length, i + winSize);
      for (let j = i; j < end; j++) {
        winSum += Math.abs(channelData[j]);
      }
      envelopes.push(winSum / (end - i));
    }

    const threshold = Math.max(0.02, peak * 0.22);
    let burstCount = 0;
    let inBurst = false;
    let silentFrames = 0;
    for (const env of envelopes) {
      if (env > threshold) {
        if (!inBurst) {
          burstCount++;
          inBurst = true;
        }
        silentFrames = 0;
      } else {
        silentFrames++;
        if (silentFrames >= 3) {
          inBurst = false;
        }
      }
    }
    if (burstCount === 0 && peak > 0.01) burstCount = 1;

    // 3. Dominant Frequency & Spectral Centroid via simple DFT on the loudest 2048-sample frame
    const fftSize = 2048;
    let loudestStart = 0;
    let maxFrameEnergy = 0;
    for (let i = 0; i + fftSize < channelData.length; i += Math.floor(fftSize / 2)) {
      let e = 0;
      for (let j = 0; j < fftSize; j += 4) {
        e += channelData[i + j] * channelData[i + j];
      }
      if (e > maxFrameEnergy) {
        maxFrameEnergy = e;
        loudestStart = i;
      }
    }

    const { dominantFreqHz, spectralCentroidHz } = computeSpectrumStats(
      channelData,
      loudestStart,
      fftSize,
      sampleRate
    );

    const burstsPerSec = durationMs > 0 ? (burstCount / durationMs) * 1000 : 1;
    const cadenceLabel: AcousticFeatures['cadenceLabel'] =
      burstsPerSec >= 1.8 ? 'מהיר' : burstsPerSec >= 0.9 ? 'בינוני' : 'איטי';

    return {
      durationMs,
      rmsEnergy: Number(rmsEnergy.toFixed(2)),
      peakAmplitude: Number(peak.toFixed(2)),
      dominantFreqHz: Math.round(dominantFreqHz),
      spectralCentroidHz: Math.round(spectralCentroidHz),
      burstCount,
      cadenceLabel,
    };
  } finally {
    await ctx.close();
  }
}

function computeSpectrumStats(
  samples: Float32Array,
  start: number,
  size: number,
  sampleRate: number
): { dominantFreqHz: number; spectralCentroidHz: number } {
  const available = Math.min(size, samples.length - start);
  if (available < 64) {
    return { dominantFreqHz: 420, spectralCentroidHz: 680 };
  }

  // Compute magnitude spectrum up to 4000 Hz using Goertzel-like bin sampling for speed
  const maxFreq = Math.min(4000, sampleRate / 2);
  const stepHz = 25;
  let maxMag = 0;
  let dominantFreqHz = 400;
  let weightedFreqSum = 0;
  let magSum = 0;

  for (let freq = 75; freq <= maxFreq; freq += stepHz) {
    const omega = (2 * Math.PI * freq) / sampleRate;
    let cosSum = 0;
    let sinSum = 0;
    for (let n = 0; n < available; n += 2) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / available));
      const s = samples[start + n] * hann;
      cosSum += s * Math.cos(omega * n);
      sinSum += s * Math.sin(omega * n);
    }
    const mag = Math.sqrt(cosSum * cosSum + sinSum * sinSum);
    if (mag > maxMag) {
      maxMag = mag;
      dominantFreqHz = freq;
    }
    weightedFreqSum += freq * mag;
    magSum += mag;
  }

  const spectralCentroidHz = magSum > 0 ? weightedFreqSum / magSum : dominantFreqHz;
  return { dominantFreqHz, spectralCentroidHz };
}

/**
 * Generates a realistic WAV audio Blob for built-in soundboard testing.
 */
export async function synthesizeSampleWav(presetId: string): Promise<Blob> {
  const sampleRate = 22050;
  let durationSec = 1.6;
  if (presetId === 'dog-happy') durationSec = 1.8;
  if (presetId === 'dog-whine') durationSec = 1.9;
  if (presetId === 'dog-growl') durationSec = 1.7;

  const offline = new OfflineAudioContext(1, Math.floor(sampleRate * durationSec), sampleRate);

  if (presetId === 'dog-alert') {
    scheduleBark(offline, 0.1, 0.24, 340, 170, 0.85);
    scheduleBark(offline, 0.52, 0.25, 360, 180, 0.9);
    scheduleBark(offline, 0.95, 0.28, 320, 155, 0.8);
  } else if (presetId === 'dog-happy') {
    scheduleBark(offline, 0.08, 0.15, 620, 420, 0.7);
    scheduleBark(offline, 0.32, 0.14, 680, 460, 0.75);
    scheduleBark(offline, 0.58, 0.15, 710, 480, 0.8);
    scheduleBark(offline, 0.86, 0.16, 650, 430, 0.7);
  } else if (presetId === 'dog-whine') {
    const osc = offline.createOscillator();
    const gain = offline.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, 0.1);
    osc.frequency.exponentialRampToValueAtTime(920, 0.85);
    osc.frequency.exponentialRampToValueAtTime(640, 1.65);
    gain.gain.setValueAtTime(0.001, 0.08);
    gain.gain.linearRampToValueAtTime(0.45, 0.3);
    gain.gain.linearRampToValueAtTime(0.35, 1.3);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.75);
    osc.connect(gain).connect(offline.destination);
    osc.start(0.08);
    osc.stop(1.78);
  } else if (presetId === 'dog-growl') {
    const osc = offline.createOscillator();
    const lfo = offline.createOscillator();
    const lfoGain = offline.createGain();
    const gain = offline.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(105, 0.1);
    osc.frequency.linearRampToValueAtTime(88, 1.5);
    lfo.frequency.value = 26;
    lfoGain.gain.value = 18;
    lfo.connect(lfoGain).connect(osc.frequency);
    gain.gain.setValueAtTime(0.001, 0.08);
    gain.gain.linearRampToValueAtTime(0.42, 0.28);
    gain.gain.linearRampToValueAtTime(0.38, 1.35);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.6);
    osc.connect(gain).connect(offline.destination);
    lfo.start(0.08);
    osc.start(0.08);
    lfo.stop(1.62);
    osc.stop(1.62);
  } else if (presetId === 'cat-meow') {
    const osc = offline.createOscillator();
    const gain = offline.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, 0.15);
    osc.frequency.exponentialRampToValueAtTime(860, 0.55);
    osc.frequency.exponentialRampToValueAtTime(430, 1.35);
    gain.gain.setValueAtTime(0.001, 0.12);
    gain.gain.linearRampToValueAtTime(0.5, 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.45);
    osc.connect(gain).connect(offline.destination);
    osc.start(0.12);
    osc.stop(1.48);
  } else {
    // bird-chirp
    [0.12, 0.36, 0.62, 0.95, 1.18].forEach((t, idx) => {
      const osc = offline.createOscillator();
      const gain = offline.createGain();
      osc.type = 'sine';
      const base = idx % 2 === 0 ? 1950 : 2250;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base + 650, t + 0.06);
      osc.frequency.exponentialRampToValueAtTime(base - 200, t + 0.12);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.4, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(gain).connect(offline.destination);
      osc.start(t);
      osc.stop(t + 0.14);
    });
  }

  const rendered = await offline.startRendering();
  return audioBufferToWavBlob(rendered);
}

function scheduleBark(
  ctx: OfflineAudioContext,
  start: number,
  dur: number,
  fStart: number,
  fEnd: number,
  volume: number
) {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(fStart, start);
  osc.frequency.exponentialRampToValueAtTime(fEnd, start + dur);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1400, start);
  filter.frequency.exponentialRampToValueAtTime(450, start + dur);

  gain.gain.setValueAtTime(0.001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

  osc.connect(filter).connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = 1;
  const sampleRate = buffer.sampleRate;
  const samples = buffer.getChannelData(0);
  const bufferLength = 44 + samples.length * 2;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
