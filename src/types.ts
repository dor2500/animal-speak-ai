export type AnimalType = 'dog' | 'cat' | 'bird';

export type ContextTag =
  | 'general'
  | 'door'
  | 'food'
  | 'play'
  | 'outside'
  | 'night';

export interface AcousticFeatures {
  durationMs: number;
  rmsEnergy: number; // 0..1 normalized
  peakAmplitude: number; // 0..1
  dominantFreqHz: number;
  spectralCentroidHz: number;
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
