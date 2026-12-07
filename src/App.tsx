import { useEffect, useRef, useState } from 'react';
import {
  Dog,
  Cat,
  Bird,
  Mic,
  Square,
  Upload,
  Volume2,
  Sparkles,
  Cpu,
  Settings,
  Trash2,
  Play,
} from 'lucide-react';
import type { AnimalType, ContextTag, TranslationResult } from './types';
import {
  analyzeAudioBlob,
  SAMPLE_PRESETS,
  synthesizeSampleWav,
} from './utils/audioAnalyzer';
import { translateAnimalAudio } from './services/translator';
import { WaveformCanvas } from './components/WaveformCanvas';

const ANIMALS: { id: AnimalType; label: string; icon: typeof Dog }[] = [
  { id: 'dog', label: 'כלב', icon: Dog },
  { id: 'cat', label: 'חתול', icon: Cat },
  { id: 'bird', label: 'ציפור', icon: Bird },
];

const CONTEXTS: { id: ContextTag; label: string }[] = [
  { id: 'general', label: 'כללי / בבית' },
  { id: 'door', label: 'ליד הדלת' },
  { id: 'food', label: 'אוכל / מים' },
  { id: 'play', label: 'משחק / טיול' },
  { id: 'outside', label: 'רעש בחוץ' },
  { id: 'night', label: 'ערב / לילה' },
];

const STORAGE_HISTORY_KEY = 'animalspeak_history_v1';
const STORAGE_KEY_GEMINI = 'animalspeak_gemini_key';

export function App() {
  const [animal, setAnimal] = useState<AnimalType>('dog');
  const [context, setContext] = useState<ContextTag>('general');
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);

  const [geminiKey, setGeminiKey] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEY_GEMINI) || '';
  });
  const [keyDraft, setKeyDraft] = useState(geminiKey);
  const [showSettings, setShowSettings] = useState(false);

  const [currentResult, setCurrentResult] = useState<TranslationResult | null>(
    null
  );
  const [history, setHistory] = useState<TranslationResult[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      return raw ? (JSON.parse(raw) as TranslationResult[]) : [];
    } catch {
      return [];
    }
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      const serializable = history.slice(0, 12).map((item) => ({
        ...item,
        audioUrl: undefined,
      }));
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(serializable));
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    return () => {
      cleanupStream();
    };
  }, []);

  function cleanupStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAnalyser(null);
  }

  async function processAudioBlob(
    blob: Blob,
    overrideAnimal?: AnimalType,
    overrideContext?: ContextTag
  ) {
    setError(null);
    setIsProcessing(true);
    try {
      const features = await analyzeAudioBlob(blob);
      const result = await translateAnimalAudio({
        audioBlob: blob,
        animal: overrideAnimal ?? animal,
        context: overrideContext ?? context,
        features,
        geminiApiKey: geminiKey,
      });
      setCurrentResult(result);
      setHistory((prev) => [result, ...prev].slice(0, 12));
    } catch (err) {
      console.error(err);
      setError('לא הצלחנו לפענח את קובץ השמע. נסו להקליט שוב בסביבה שקטה יותר.');
    } finally {
      setIsProcessing(false);
    }
  }

  async function startRecording() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const node = ctx.createAnalyser();
      node.fftSize = 256;
      source.connect(node);
      setAnalyser(node);

      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        cleanupStream();
        await processAudioBlob(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      cleanupStream();
      setError(
        'אין גישה למיקרופון. אשרו גישה בדפדפן, העלו קובץ שמע, או נסו את דוגמאות השמע למטה.'
      );
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await processAudioBlob(file);
    e.target.value = '';
  }

  async function handleSampleClick(presetId: string) {
    const preset = SAMPLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setAnimal(preset.animal);
    setContext(preset.context);
    setError(null);
    setIsProcessing(true);

    try {
      const wavBlob = await synthesizeSampleWav(preset.id);
      const url = URL.createObjectURL(wavBlob);
      const audio = new Audio(url);
      audio.play().catch(() => {});
      await processAudioBlob(wavBlob, preset.animal, preset.context);
    } catch {
      setError('שגיאה ביצירת דוגמת השמע.');
      setIsProcessing(false);
    }
  }

  function saveGeminiKey() {
    const trimmed = keyDraft.trim();
    setGeminiKey(trimmed);
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY_GEMINI, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY_GEMINI);
    }
    setShowSettings(false);
  }

  const toneClassMap: Record<TranslationResult['emotionTone'], string> = {
    alert: 'tone-alert',
    happy: 'tone-happy',
    need: 'tone-need',
    anxious: 'tone-anxious',
    playful: 'tone-playful',
    calm: 'tone-calm',
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Dog size={24} />
          </div>
          <div>
            <h1 className="brand-title">שפת חיה — AnimalSpeak AI</h1>
            <p className="brand-sub">
              ניתוח אקוסטי ותרגום קולות של כלבים ובעלי חיים לעברית
            </p>
          </div>
        </div>

        <div className="topbar-actions">
          <span
            className={`mode-pill ${geminiKey ? 'is-gemini' : ''}`}
            title="מנוע הניתוח הפעיל"
          >
            {geminiKey ? (
              <>
                <Sparkles size={14} />
                Gemini AI פעיל
              </>
            ) : (
              <>
                <Cpu size={14} />
                ניתוח אקוסטי מקומי
              </>
            )}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowSettings((v) => !v)}
          >
            <Settings size={16} />
            הגדרות AI
          </button>
        </div>
      </header>

      {showSettings && (
        <section className="settings-drawer" aria-label="הגדרות מנוע AI">
          <strong>חיבור Gemini AI לניתוח שמע מתקדם (אופציונלי)</strong>
          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            ללא מפתח API האפליקציה מנתחת את גלי הקול מקומית בדפדפן. הזנת מפתח Gemini
            תשלח את השמע ישירות למודל Gemini 2.5 Flash לתרגום עמוק יותר (נשמר בדפדפן בלבד).
          </p>
          <div className="settings-row">
            <input
              type="password"
              className="api-input"
              placeholder="AIzaSy..."
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
            />
            <button
              type="button"
              className="primary-record-btn"
              style={{ padding: '9px 16px', fontSize: '0.88rem' }}
              onClick={saveGeminiKey}
            >
              שמור הגדרה
            </button>
          </div>
        </section>
      )}

      <div className="hero-intro">
        <h2>מה הכלב מנסה להגיד לכם עכשיו?</h2>
        <p>
          הקליטו נביחה, יבבה או נהמה בזמן אמת, העלו הקלטה קיימת, או בדקו מיד עם
          דוגמאות הקול המובנות.
        </p>
      </div>

      <main className="studio-grid">
        <section className="panel">
          <span className="section-label">1. בחרו בעל חיים</span>
          <div className="chip-row" style={{ marginBottom: '16px' }}>
            {ANIMALS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`animal-btn ${animal === item.id ? 'active' : ''}`}
                  onClick={() => setAnimal(item.id)}
                >
                  <Icon size={18} />
                  {item.label}
                </button>
              );
            })}
          </div>

          <span className="section-label">2. מה קורה מסביב? (משפר את דיוק ההקשר)</span>
          <div className="chip-row">
            {CONTEXTS.map((ctx) => (
              <button
                key={ctx.id}
                type="button"
                className={`context-chip ${context === ctx.id ? 'active' : ''}`}
                onClick={() => setContext(ctx.id)}
              >
                {ctx.label}
              </button>
            ))}
          </div>

          <div className="capture-box">
            <WaveformCanvas
              analyser={analyser}
              isRecording={isRecording}
              isProcessing={isProcessing}
            />

            <div className="capture-actions">
              {!isRecording ? (
                <button
                  type="button"
                  className="primary-record-btn"
                  onClick={startRecording}
                  disabled={isProcessing}
                >
                  <Mic size={19} />
                  הקלט עכשיו
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-record-btn recording"
                  onClick={stopRecording}
                >
                  <Square size={17} />
                  עצור ופענח
                </button>
              )}

              <button
                type="button"
                className="secondary-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRecording || isProcessing}
              >
                <Upload size={17} />
                העלה קובץ שמע
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                hidden
                onChange={handleFileUpload}
              />
            </div>

            {error && <div className="error-banner">{error}</div>}

            <div className="soundboard">
              <span className="section-label">
                אין כלב לידכם כרגע? לחצו לבדיקה מיידית עם דוגמאות קול:
              </span>
              <div className="sample-grid">
                {SAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="sample-card"
                    disabled={isRecording || isProcessing}
                    onClick={() => handleSampleClick(preset.id)}
                  >
                    <div>
                      <span className="sample-card-title">{preset.label}</span>
                      <span className="sample-card-sub">{preset.sublabel}</span>
                    </div>
                    <Play size={16} color="var(--accent)" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {currentResult && (
          <section className="panel result-panel" aria-live="polite">
            <div className="result-header">
              <span
                className={`emotion-badge ${toneClassMap[currentResult.emotionTone]}`}
              >
                {currentResult.emotion} · ביטחון {currentResult.confidence}%
              </span>

              {currentResult.audioUrl && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    const a = new Audio(currentResult.audioUrl);
                    a.play().catch(() => {});
                  }}
                >
                  <Volume2 size={16} />
                  השמע הקלטה
                </button>
              )}
            </div>

            <blockquote className="quote-box">
              "{currentResult.hebrewQuote}"
            </blockquote>

            <div className="result-details">
              <div className="detail-card">
                <h4>ניתוח הקול</h4>
                <p>{currentResult.explanation}</p>
              </div>
              <div className="detail-card">
                <h4>מה כדאי לעשות עכשיו?</h4>
                <p>{currentResult.ownerAdvice}</p>
              </div>
            </div>

            <div className="metrics-bar">
              <span className="metric-chip">
                תדר דומיננטי: {currentResult.features.dominantFreqHz}Hz
              </span>
              <span className="metric-chip">
                פרצי קול: {currentResult.features.burstCount}
              </span>
              <span className="metric-chip">
                קצב: {currentResult.features.cadenceLabel}
              </span>
              <span className="metric-chip">
                עוצמה: {Math.round(currentResult.features.rmsEnergy * 100)}%
              </span>
              <span className="metric-chip">
                משך: {currentResult.features.durationMs}ms
              </span>
            </div>
          </section>
        )}

        {history.length > 0 && (
          <section className="panel">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '12px',
              }}
            >
              <span className="section-label" style={{ margin: 0 }}>
                תרגומים אחרונים ({history.length})
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setHistory([])}
              >
                <Trash2 size={14} />
                נקה היסטוריה
              </button>
            </div>

            <div className="history-list">
              {history.map((item) => (
                <div key={item.id} className="history-item">
                  <div>
                    <p className="history-quote">"{item.hebrewQuote}"</p>
                    <span className="history-meta">
                      {item.emotion} · תדר {item.features.dominantFreqHz}Hz ·{' '}
                      {new Date(item.timestamp).toLocaleTimeString('he-IL', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <span
                    className={`emotion-badge ${toneClassMap[item.emotionTone]}`}
                    style={{ fontSize: '0.75rem', padding: '3px 9px' }}
                  >
                    {item.confidence}%
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
