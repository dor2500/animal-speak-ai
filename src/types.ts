export type AnimalType = 'dog' | 'cat' | 'bird' | 'horse' | 'cow' | 'sheep';

export type ContextTag =
  | 'general'
  | 'door'
  | 'food'
  | 'play'
  | 'outside'
  | 'night';

export type PitchContour = 'עולה' | 'יורד' | 'יציב' | 'מתחלף';

export interface AcousticFeatures {
  durationMs: number;
  rmsEnergy: number; // 0..1 normalized
  peakAmplitude: number; // 0..1
  dominantFreqHz: number;
  fundamentalFreqHz: number; // F0 via autocorrelation
  spectralCentroidHz: number;
  zeroCrossingRate: number; // 0..1 roughness/noisiness indicator
  pitchContour: PitchContour;
  attackSharpness: 'חד' | 'הדרגתי';
  burstCount: number;
  cadenceLabel: 'איטי' | 'בינוני' | 'מהיר';
}

export interface TranslationResult {
  id: string;
  timestamp: number;
  animal: AnimalType;
  context: ContextTag;
  hebrewQuote: string;
  emotion: string;
  emotionTone: 'alert' | 'happy' | 'need' | 'anxious' | 'playful' | 'calm';
  confidence: number; // 0..100
  explanation: string;
  ownerAdvice: string;
  features: AcousticFeatures;
  engine: 'gemini' | 'local-dsp';
  audioUrl?: string;
}

export interface SamplePreset {
  id: string;
  animal: AnimalType;
  label: string;
  sublabel: string;
  context: ContextTag;
}
