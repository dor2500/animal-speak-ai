import type { AcousticFeatures, PitchContour, SamplePreset } from '../types';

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
    sublabel: 'תדר נמוך ומחוספס',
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
  {
    id: 'horse-whinny',
    animal: 'horse',
    label: 'צהלת סוס נרגשת',
    sublabel: 'תדר גבוה ויורד בקצב',
    context: 'outside',
  },
  {
    id: 'cow-moo',
    animal: 'cow',
    label: 'געיית פרה ממושכת',
    sublabel: 'תהודה נמוכה וחמה',
    context: 'food',
  },
  {
    id: 'sheep-bleat',
    animal: 'sheep',
    label: 'פעיית כבשה / עז',
    sublabel: 'רטט קולי בינוני-מהיר',
    context: 'general',
  },
];

/**
 * Decodes an audio Blob and extracts multi-frame acoustic features using Web Audio API.
 */
export async function analyzeAudioBlob(blob: Blob): Promise<AcousticFeatures> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const durationMs = Math.round(audioBuffer.duration * 1000);

    // 1. RMS Energy, Peak Amplitude & Zero-Crossing Rate
    let sumSq = 0;
    let peak = 0;
    let zeroCrossings = 0;
    let activeSamples = 0;

    for (let i = 0; i < channelData.length; i++) {
      const s = channelData[i];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      sumSq += s * s;
      if (i > 0 && abs > 0.015) {
        activeSamples++;
        if ((channelData[i - 1] >= 0 && s < 0) || (channelData[i - 1] < 0 && s >= 0)) {
          zeroCrossings++;
        }
      }
    }
    const rmsEnergy = Math.min(
      1,
      Math.sqrt(sumSq / Math.max(1, channelData.length)) * 2.5
    );
    const zeroCrossingRate = Number(
      Math.min(1, (zeroCrossings / Math.max(1, activeSamples)) * 4).toFixed(2)
    );

    // 2. Burst detection (20ms envelope windows)
    const winSize = Math.max(1, Math.floor(sampleRate * 0.02));
    const envelopes: number[] = [];
    for (let i = 0; i < channelData.length; i += winSize) {
      let winSum = 0;
      const end = Math.min(channelData.length, i + winSize);
      for (let j = i; j < end; j++) {
        winSum += Math.abs(channelData[j]);
      }
      envelopes.push(winSum / (end - i));
    }

    const threshold = Math.max(0.018, peak * 0.2);
    let burstCount = 0;
    let inBurst = false;
    let silentFrames = 0;
    let firstBurstStartIdx = -1;
    let firstBurstPeakIdx = -1;
    let firstBurstMax = 0;

    for (let idx = 0; idx < envelopes.length; idx++) {
      const env = envelopes[idx];
      if (env > threshold) {
        if (!inBurst) {
          burstCount++;
          inBurst = true;
          if (firstBurstStartIdx === -1) firstBurstStartIdx = idx;
        }
        if (burstCount === 1 && env > firstBurstMax) {
          firstBurstMax = env;
          firstBurstPeakIdx = idx;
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

    const attackFrames =
      firstBurstStartIdx >= 0 && firstBurstPeakIdx >= firstBurstStartIdx
        ? firstBurstPeakIdx - firstBurstStartIdx
        : 2;
    const attackSharpness: AcousticFeatures['attackSharpness'] =
      attackFrames <= 3 ? 'חד' : 'הדרגתי';

    // 3. Multi-frame spectrum averaging across active frames
    const fftSize = 2048;
    const activeFrameStarts: number[] = [];
    const frameEnergyThreshold = Math.max(0.0005, peak * peak * 0.08);
    for (let i = 0; i + fftSize < channelData.length; i += Math.floor(fftSize / 2)) {
      let e = 0;
      for (let j = 0; j < fftSize; j += 4) {
        e += channelData[i + j] * channelData[i + j];
      }
      if (e / (fftSize / 4) >= frameEnergyThreshold) {
        activeFrameStarts.push(i);
      }
    }
    if (activeFrameStarts.length === 0) activeFrameStarts.push(0);

    const { dominantFreqHz, spectralCentroidHz } = computeAveragedSpectrum(
      channelData,
      activeFrameStarts.slice(0, 8),
      fftSize,
      sampleRate
    );

    // 4. Autocorrelation F0 + Pitch Contour (first half vs second half)
    const firstFrame = activeFrameStarts[0];
    const midFrame = activeFrameStarts[Math.floor(activeFrameStarts.length / 2)];
    const lastFrame = activeFrameStarts[activeFrameStarts.length - 1];

    const f0Start = estimateF0Autocorrelation(channelData, firstFrame, fftSize, sampleRate);
    const f0Mid = estimateF0Autocorrelation(channelData, midFrame, fftSize, sampleRate);
    const f0End = estimateF0Autocorrelation(channelData, lastFrame, fftSize, sampleRate);

    const validF0s = [f0Start, f0Mid, f0End].filter((f) => f > 0);
    const fundamentalFreqHz =
      validF0s.length > 0
        ? Math.round(validF0s.reduce((a, b) => a + b, 0) / validF0s.length)
        : dominantFreqHz;

    let pitchContour: PitchContour = 'יציב';
    if (f0Start > 0 && f0End > 0) {
      const ratio = f0End / f0Start;
      if (f0Mid > f0Start * 1.15 && f0End < f0Mid * 0.9) {
        pitchContour = 'מתחלף';
      } else if (ratio >= 1.14) {
        pitchContour = 'עולה';
      } else if (ratio <= 0.86) {
        pitchContour = 'יורד';
      }
    }

    const burstsPerSec = durationMs > 0 ? (burstCount / durationMs) * 1000 : 1;
    const cadenceLabel: AcousticFeatures['cadenceLabel'] =
      burstsPerSec >= 1.8 ? 'מהיר' : burstsPerSec >= 0.9 ? 'בינוני' : 'איטי';

    return {
      durationMs,
      rmsEnergy: Number(rmsEnergy.toFixed(2)),
      peakAmplitude: Number(peak.toFixed(2)),
      dominantFreqHz: Math.round(dominantFreqHz),
      fundamentalFreqHz,
      spectralCentroidHz: Math.round(spectralCentroidHz),
      zeroCrossingRate,
      pitchContour,
      attackSharpness,
      burstCount,
      cadenceLabel,
    };
  } finally {
    await ctx.close();
  }
}

function computeAveragedSpectrum(
  samples: Float32Array,
  frameStarts: number[],
  size: number,
  sampleRate: number
): { dominantFreqHz: number; spectralCentroidHz: number } {
  const maxFreq = Math.min(4200, sampleRate / 2);
  const stepHz = 25;
  const numBins = Math.floor((maxFreq - 75) / stepHz) + 1;
  const avgMags = new Float64Array(numBins);

  for (const start of frameStarts) {
    const available = Math.min(size, samples.length - start);
    if (available < 64) continue;

    for (let b = 0; b < numBins; b++) {
      const freq = 75 + b * stepHz;
      const omega = (2 * Math.PI * freq) / sampleRate;
      let cosSum = 0;
      let sinSum = 0;
      for (let n = 0; n < available; n += 2) {
        const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / available));
        const s = samples[start + n] * hann;
        cosSum += s * Math.cos(omega * n);
        sinSum += s * Math.sin(omega * n);
      }
      avgMags[b] += Math.sqrt(cosSum * cosSum + sinSum * sinSum);
    }
  }

  let maxMag = 0;
  let dominantFreqHz = 400;
  let weightedFreqSum = 0;
  let magSum = 0;

  for (let b = 0; b < numBins; b++) {
    const freq = 75 + b * stepHz;
    const mag = avgMags[b];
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

function estimateF0Autocorrelation(
  samples: Float32Array,
  start: number,
  size: number,
  sampleRate: number
): number {
  const available = Math.min(size, samples.length - start);
  if (available < 256) return 0;

  const minLag = Math.floor(sampleRate / 2600);
  const maxLag = Math.min(Math.floor(available / 2), Math.floor(sampleRate / 70));
  if (maxLag <= minLag) return 0;

  let rms = 0;
  for (let i = 0; i < available; i++) {
    rms += samples[start + i] * samples[start + i];
  }
  rms = Math.sqrt(rms / available);
  if (rms < 0.015) return 0;

  let bestLag = -1;
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < available - lag; i += 2) {
      const a = samples[start + i];
      const b = samples[start + i + lag];
      corr += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    const normalized = denom > 0 ? corr / denom : 0;
    if (normalized > bestCorr) {
      bestCorr = normalized;
      bestLag = lag;
    }
  }

  if (bestCorr < 0.35 || bestLag <= 0) return 0;
  return Math.round(sampleRate / bestLag);
}

/**
 * Generates realistic WAV audio Blobs for built-in soundboard testing.
 */
export async function synthesizeSampleWav(presetId: string): Promise<Blob> {
  const sampleRate = 22050;
  let durationSec = 1.65;
  if (presetId === 'dog-whine' || presetId === 'cow-moo') durationSec = 1.95;

  const offline = new OfflineAudioContext(
    1,
    Math.floor(sampleRate * durationSec),
    sampleRate
  );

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
    osc.frequency.exponentialRampToValueAtTime(940, 0.95);
    osc.frequency.exponentialRampToValueAtTime(760, 1.7);
    gain.gain.setValueAtTime(0.001, 0.08);
    gain.gain.linearRampToValueAtTime(0.45, 0.35);
    gain.gain.linearRampToValueAtTime(0.35, 1.35);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.8);
    osc.connect(gain).connect(offline.destination);
    osc.start(0.08);
    osc.stop(1.85);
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
    osc.frequency.exponentialRampToValueAtTime(880, 0.55);
    osc.frequency.exponentialRampToValueAtTime(430, 1.35);
    gain.gain.setValueAtTime(0.001, 0.12);
    gain.gain.linearRampToValueAtTime(0.5, 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.45);
    osc.connect(gain).connect(offline.destination);
    osc.start(0.12);
    osc.stop(1.48);
  } else if (presetId === 'horse-whinny') {
    const osc = offline.createOscillator();
    const lfo = offline.createOscillator();
    const lfoGain = offline.createGain();
    const gain = offline.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, 0.08);
    osc.frequency.exponentialRampToValueAtTime(520, 1.45);
    lfo.frequency.value = 14;
    lfoGain.gain.value = 45;
    lfo.connect(lfoGain).connect(osc.frequency);
    const filter = offline.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    gain.gain.setValueAtTime(0.001, 0.08);
    gain.gain.linearRampToValueAtTime(0.55, 0.2);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.5);
    osc.connect(filter).connect(gain).connect(offline.destination);
    lfo.start(0.08);
    osc.start(0.08);
    lfo.stop(1.52);
    osc.stop(1.52);
  } else if (presetId === 'cow-moo') {
    const osc = offline.createOscillator();
    const filter = offline.createBiquadFilter();
    const gain = offline.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(135, 0.1);
    osc.frequency.linearRampToValueAtTime(165, 0.75);
    osc.frequency.linearRampToValueAtTime(125, 1.75);
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    gain.gain.setValueAtTime(0.001, 0.1);
    gain.gain.linearRampToValueAtTime(0.55, 0.4);
    gain.gain.linearRampToValueAtTime(0.45, 1.4);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.85);
    osc.connect(filter).connect(gain).connect(offline.destination);
    osc.start(0.1);
    osc.stop(1.88);
  } else if (presetId === 'sheep-bleat') {
    const osc = offline.createOscillator();
    const lfo = offline.createOscillator();
    const lfoGain = offline.createGain();
    const filter = offline.createBiquadFilter();
    const gain = offline.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(310, 0.12);
    osc.frequency.linearRampToValueAtTime(290, 1.25);
    lfo.frequency.value = 20;
    lfoGain.gain.value = 30;
    lfo.connect(lfoGain).connect(osc.frequency);
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    gain.gain.setValueAtTime(0.001, 0.1);
    gain.gain.linearRampToValueAtTime(0.5, 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, 1.35);
    osc.connect(filter).connect(gain).connect(offline.destination);
    lfo.start(0.1);
    osc.start(0.1);
    lfo.stop(1.38);
    osc.stop(1.38);
  } else {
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
