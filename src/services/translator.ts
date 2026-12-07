import type { AcousticFeatures, AnimalType, ContextTag, TranslationResult } from '../types';

const ANIMAL_NAMES_HE: Record<AnimalType, string> = {
  dog: 'כלב',
  cat: 'חתול',
  bird: 'ציפור',
};

const CONTEXT_NAMES_HE: Record<ContextTag, string> = {
  general: 'כללי / בבית',
  door: 'ליד הדלת או הכניסה',
  food: 'ליד קערת האוכל או המים',
  play: 'בזמן משחק או טיול',
  outside: 'בחוץ / מול רעש ברחוב',
  night: 'בערב או בלילה',
};

export async function translateAnimalAudio(params: {
  audioBlob: Blob;
  animal: AnimalType;
  context: ContextTag;
  features: AcousticFeatures;
  geminiApiKey?: string;
}): Promise<TranslationResult> {
  const { audioBlob, animal, context, features, geminiApiKey } = params;
  const audioUrl = URL.createObjectURL(audioBlob);

  if (geminiApiKey && geminiApiKey.trim().length > 10) {
    try {
      const aiResult = await translateWithGemini(
        audioBlob,
        animal,
        context,
        features,
        geminiApiKey.trim()
      );
      return {
        ...aiResult,
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        animal,
        context,
        features,
        engine: 'gemini',
        audioUrl,
      };
    } catch (err) {
      console.warn('Gemini audio translation failed, falling back to local DSP:', err);
    }
  }

  const localResult = translateLocally(animal, context, features);
  return {
    ...localResult,
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    animal,
    context,
    features,
    engine: 'local-dsp',
    audioUrl,
  };
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function translateWithGemini(
  audioBlob: Blob,
  animal: AnimalType,
  context: ContextTag,
  features: AcousticFeatures,
  apiKey: string
): Promise<Omit<TranslationResult, 'id' | 'timestamp' | 'animal' | 'context' | 'features' | 'engine' | 'audioUrl'>> {
  const base64Audio = await blobToBase64(audioBlob);
  const mimeType = audioBlob.type || 'audio/wav';

  const prompt = `אתה מומחה לביואקוסטיקה והתנהגות בעלי חיים.
האזן לקובץ השמע המצורף של ${ANIMAL_NAMES_HE[animal]}.
הקשר שצוין על ידי הבעלים: ${CONTEXT_NAMES_HE[context]}.
מדדים אקוסטיים שנמדדו: תדר דומיננטי ${features.dominantFreqHz}Hz, מספר פרצי קול ${features.burstCount}, קצב ${features.cadenceLabel}, עוצמה ${Math.round(features.rmsEnergy * 100)}%, משך ${features.durationMs}ms.

נתח את הקול והחזר אך ורק JSON תקני במבנה הבא (בעברית טבעית וברורה):
{
  "hebrewQuote": "משפט קצר בגוף ראשון שמתרגם מה בעל החיים 'אומר' עכשיו בעברית",
  "emotion": "שם הרגש או המצב ב-1 עד 3 מילים",
  "emotionTone": "אחד מתוך: alert | happy | need | anxious | playful | calm",
  "confidence": מספר בין 60 ל-98,
  "explanation": "הסבר קצר של 1-2 משפטים על מה שמאפיין את הצליל הזה",
  "ownerAdvice": "המלצה מעשית אחת לבעלים מה כדאי לעשות כרגע"
}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: base64Audio,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.4,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini API HTTP ${response.status}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Empty response from Gemini');
  }

  const parsed = JSON.parse(text);
  return {
    hebrewQuote: String(parsed.hebrewQuote || 'אני מנסה למשוך את תשומת הלב שלך!'),
    emotion: String(parsed.emotion || 'תקשורת פעילה'),
    emotionTone: ['alert', 'happy', 'need', 'anxious', 'playful', 'calm'].includes(parsed.emotionTone)
      ? parsed.emotionTone
      : 'need',
    confidence: Math.min(99, Math.max(50, Number(parsed.confidence) || 84)),
    explanation: String(parsed.explanation || 'ניתוח השמע זיהה דפוס קולי מובהק.'),
    ownerAdvice: String(parsed.ownerAdvice || 'בדקו את סביבת בעל החיים והגיבו בקול רגוע.'),
  };
}

function translateLocally(
  animal: AnimalType,
  context: ContextTag,
  features: AcousticFeatures
): Omit<TranslationResult, 'id' | 'timestamp' | 'animal' | 'context' | 'features' | 'engine' | 'audioUrl'> {
  const { dominantFreqHz, burstCount, cadenceLabel, rmsEnergy, durationMs } = features;

  if (animal === 'dog') {
    // Low-frequency sustained growl / warning
    if (dominantFreqHz < 220 && burstCount <= 2 && durationMs > 700) {
      return {
        hebrewQuote:
          context === 'play'
            ? 'אני משחק חזק! זה בצחוק, אבל אני לגמרי בעניין!'
            : 'משהו כאן מלחיץ אותי — תנו לי מרחב ואל תתקרבו מהר מדי.',
        emotion: context === 'play' ? 'להט משחק' : 'אזהרה ומתח',
        emotionTone: context === 'play' ? 'playful' : 'alert',
        confidence: 86,
        explanation: `זוהה צליל בתדר נמוך (${dominantFreqHz}Hz) ומתמשך, אופייני לנהמה או אזהרה קולית.`,
        ownerAdvice:
          context === 'play'
            ? 'עקבו אחרי שפת הגוף (זנב משוחרר ואוזניים רפויות) כדי לוודא שהמשחק נשאר נעים.'
            : 'שמרו על מרחק בטוח, אל תגערו בכלב, והרחיקו בעדינות את הגורם המאיים.',
      };
    }

    // High-pitched sustained whine / request
    if (dominantFreqHz >= 480 && burstCount <= 2 && durationMs >= 850 && cadenceLabel === 'איטי') {
      const quoteByContext: Record<ContextTag, string> = {
        general: 'משעמם לי או שאני צריך משהו ממך… אפשר יחס?',
        door: 'אני ממש צריך לצאת החוצה עכשיו! בוא נלך לטיול.',
        food: 'קערת האוכל או המים קוראת לי — אפשר לבדוק מה יש שם?',
        play: 'תזרוק לי את הכדור! אני מחכה כבר.',
        outside: 'אני קצת לחוץ מהסביבה ורוצה להרגיש בטוח לידך.',
        night: 'חשוך ושקט לי מדי, אפשר לישון קרוב אליך?',
      };
      return {
        hebrewQuote: quoteByContext[context],
        emotion: 'בקשה / כמיהה',
        emotionTone: 'need',
        confidence: 89,
        explanation: `יבבה מתמשכת בתדר גבוה (${dominantFreqHz}Hz) ללא פרצי נביחה חדים מעידה על בקשה, תסכול קל או צורך פיזי.`,
        ownerAdvice: 'בדקו אם הגיע זמן הטיול, המים או האוכל. אם הכל תקין, המתינו לרגע של שקט לפני מתן תשומת לב.',
      };
    }

    // Fast high-pitched multiple barks -> happy / excited
    if (dominantFreqHz >= 430 && burstCount >= 3 && cadenceLabel === 'מהיר') {
      return {
        hebrewQuote:
          context === 'door'
            ? 'יש!! הגעת הביתה! כל כך חיכיתי לך!'
            : 'איזה כיף! בוא נשחק עכשיו, אני מלא באנרגיה!',
        emotion: 'שמחה והתרגשות',
        emotionTone: 'happy',
        confidence: 91,
        explanation: `${burstCount} נביחות קצרות ומהירות בטון גבוה (${dominantFreqHz}Hz) מאפיינות התרגשות חיובית וציפייה.`,
        ownerAdvice: 'זה זמן מעולה למשחק קצר, ליטוף או תרגול פקודה מהנה לניתוב האנרגיה.',
      };
    }

    // Sharp mid-low multiple barks -> alert / territorial
    if (burstCount >= 2 || rmsEnergy >= 0.35) {
      const alertQuotes: Record<ContextTag, string> = {
        general: 'היי! שמעתי משהו חשוד, כדאי שתבדקו איתי!',
        door: 'מישהו מתקרב לדלת! אני שומר על הבית, בואו לראות!',
        food: 'הלו? לא שכחתם אותי במקרה? הגיע הזמן לאכול!',
        play: 'יאללה, זוזו! אני מוכן לאקשן!',
        outside: 'יש כאן תנועה או כלב אחר באזור — אני דרוך!',
        night: 'שמעתי רחש בחוץ בחושך! הכול בסדר שם?',
      };
      return {
        hebrewQuote: alertQuotes[context],
        emotion: 'דריכות והתרעה',
        emotionTone: 'alert',
        confidence: 88,
        explanation: `נמדדו ${burstCount} פרצי נביחה תקיפים בתדר בינוני-נמוך (${dominantFreqHz}Hz) ועוצמה של ${Math.round(rmsEnergy * 100)}%.`,
        ownerAdvice: 'גשו לבדוק מה עורר את תשומת הלב, אמרו "הכול בסדר" בקול רגוע והסיטו את המיקוד לפקודה מוכרת.',
      };
    }

    // Soft single bark / check-in
    return {
      hebrewQuote: 'היי, אני כאן! רק בודק שאתם שמים לב אליי.',
      emotion: 'סקרנות ופנייה',
      emotionTone: 'playful',
      confidence: 79,
      explanation: `נביחה בודדת ומתונה (${dominantFreqHz}Hz) המשמשת לרוב כ"קריאת כיוון" או הזמנה לאינטראקציה.`,
      ownerAdvice: 'הביטו לכיוון שאליו הכלב מסתכל כדי להבין מה מושך את סקרנותו.',
    };
  }

  if (animal === 'cat') {
    if (dominantFreqHz >= 550 && burstCount >= 2) {
      return {
        hebrewQuote:
          context === 'food'
            ? 'הקערה ריקה כבר דקה שלמה! הגשה מיידית בבקשה.'
            : 'תפתחו לי את הדלת או תנו לי יחס — עכשיו!',
        emotion: 'דרישה נחרצת',
        emotionTone: 'need',
        confidence: 87,
        explanation: `רצף יללות בתדר גבוה (${dominantFreqHz}Hz) עם ${burstCount} מקטעים מעיד על בקשה ברורה או חוסר סבלנות.`,
        ownerAdvice: 'בדקו מזון, מים נקיים או דלת סגורה שהחתול רגיל לעבור דרכה.',
      };
    }

    if (dominantFreqHz < 300) {
      return {
        hebrewQuote: 'נעים לי ורגוע… או שמשהו קצת מציק לי כרגע.',
        emotion: 'שלווה / אי-נוחות קלה',
        emotionTone: 'calm',
        confidence: 80,
        explanation: `קול בתדר נמוך (${dominantFreqHz}Hz) ללא פרצים חדים אופייני לגרגור עמוק או מלמול רגוע.`,
        ownerAdvice: 'שימו לב אם הגוף רפוי וממצמץ באיטיות (סימן לאהבה) או מתוח.',
      };
    }

    return {
      hebrewQuote: 'שלום לך! שמתי לב אליך, מה קורה בבית?',
      emotion: 'ברכה וסקרנות',
      emotionTone: 'happy',
      confidence: 85,
      explanation: `יללה מלודית ומתונה (${dominantFreqHz}Hz) היא הדרך הקלאסית של חתולים לברך בני אדם.`,
      ownerAdvice: 'החזירו דיבור רך או הושיטו יד להרחה ולליטוף קל באזור הלחיים.',
    };
  }

  // Bird
  if (burstCount >= 3 || cadenceLabel === 'מהיר') {
    return {
      hebrewQuote: 'בוקר טוב עולם! יש פה המון אנרגיה וחדשות לספר!',
      emotion: 'עליזות ותקשורת',
      emotionTone: 'happy',
      confidence: 88,
      explanation: `רצף ציוצים מהיר (${burstCount} פולסים) בתדר גבוה (${dominantFreqHz}Hz) אופייני לשירה חברתית והתרגשות.`,
      ownerAdvice: 'דברו או שרקו בחזרה בקצב דומה — ציפורים אוהבות תגובה קולית.',
    };
  }

  return {
    hebrewQuote: 'אני בודק מי נמצא בסביבה, הכל שקט כאן?',
    emotion: 'קריאת קשר',
    emotionTone: 'calm',
    confidence: 82,
    explanation: `ציוץ בודד וחד בתדר ${dominantFreqHz}Hz משמש כ"קריאת קשר" לוודא שהלהקה (או אתם) בסביבה.`,
    ownerAdvice: 'שריקה קצרה חזרה תרגיע את הציפור ותאשר לה שאתם באזור.',
  };
}
