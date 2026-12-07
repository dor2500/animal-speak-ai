import type { AcousticFeatures, AnimalType, ContextTag, TranslationResult } from '../types';

const ANIMAL_NAMES_HE: Record<AnimalType, string> = {
  dog: 'כלב',
  cat: 'חתול',
  bird: 'ציפור',
  horse: 'סוס',
  cow: 'פרה',
  sheep: 'כבשה / עז',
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
): Promise<
  Omit<
    TranslationResult,
    'id' | 'timestamp' | 'animal' | 'context' | 'features' | 'engine' | 'audioUrl'
  >
> {
  const base64Audio = await blobToBase64(audioBlob);
  const mimeType = audioBlob.type || 'audio/wav';

  const prompt = `אתה מומחה לביואקוסטיקה והתנהגות בעלי חיים.
האזן לקובץ השמע המצורף של ${ANIMAL_NAMES_HE[animal]}.
הקשר שצוין על ידי הבעלים: ${CONTEXT_NAMES_HE[context]}.
מדדים אקוסטיים מדויקים שנמדדו:
- תדר יסודי (F0): ${features.fundamentalFreqHz}Hz
- תדר דומיננטי: ${features.dominantFreqHz}Hz
- מרכז ספקטרלי: ${features.spectralCentroidHz}Hz
- מתאר טון (Pitch Contour): ${features.pitchContour}
- פתיחת צליל (Attack): ${features.attackSharpness}
- חספוס/חציית אפס (ZCR): ${features.zeroCrossingRate}
- מספר פרצי קול: ${features.burstCount} (${features.cadenceLabel})
- עוצמה: ${Math.round(features.rmsEnergy * 100)}%, משך: ${features.durationMs}ms.

נתח את הקול והחזר אך ורק JSON תקני במבנה הבא (בעברית טבעית וברורה):
{
  "hebrewQuote": "משפט קצר בגוף ראשון שמתרגם מה בעל החיים 'אומר' עכשיו בעברית",
  "emotion": "שם הרגש או המצב ב-1 עד 3 מילים",
  "emotionTone": "אחד מתוך: alert | happy | need | anxious | playful | calm",
  "confidence": מספר בין 65 ל-98,
  "explanation": "הסבר קצר של 1-2 משפטים על מה שמאפיין את הצליל הזה",
  "ownerAdvice": "המלצה מעשית אחת לבעלים מה כדאי לעשות כרגע"
}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;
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
        temperature: 0.35,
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
    emotionTone: ['alert', 'happy', 'need', 'anxious', 'playful', 'calm'].includes(
      parsed.emotionTone
    )
      ? parsed.emotionTone
      : 'need',
    confidence: Math.min(99, Math.max(55, Number(parsed.confidence) || 86)),
    explanation: String(parsed.explanation || 'ניתוח השמע זיהה דפוס קולי מובהק.'),
    ownerAdvice: String(parsed.ownerAdvice || 'בדקו את סביבת בעל החיים והגיבו בקול רגוע.'),
  };
}

function translateLocally(
  animal: AnimalType,
  context: ContextTag,
  features: AcousticFeatures
): Omit<
  TranslationResult,
  'id' | 'timestamp' | 'animal' | 'context' | 'features' | 'engine' | 'audioUrl'
> {
  const {
    fundamentalFreqHz,
    dominantFreqHz,
    pitchContour,
    attackSharpness,
    zeroCrossingRate,
    burstCount,
    cadenceLabel,
    rmsEnergy,
    durationMs,
  } = features;

  const pitch = fundamentalFreqHz > 0 ? fundamentalFreqHz : dominantFreqHz;

  if (animal === 'dog') {
    // Low-frequency sustained growl / warning
    if (pitch < 210 && burstCount <= 2 && durationMs > 650 && (attackSharpness === 'הדרגתי' || zeroCrossingRate >= 0.12)) {
      return {
        hebrewQuote:
          context === 'play'
            ? 'אני משחק חזק! זה בצחוק, אבל אני לגמרי בעניין!'
            : 'משהו כאן מלחיץ אותי — תנו לי מרחב ואל תתקרבו מהר מדי.',
        emotion: context === 'play' ? 'להט משחק' : 'אזהרה ומתח',
        emotionTone: context === 'play' ? 'playful' : 'alert',
        confidence: 90,
        explanation: `זוהה תדר יסודי נמוך (${pitch}Hz), ממושך ועם חספוס קולי (${zeroCrossingRate}) — מאפיין מובהק של נהמה או אזהרה.`,
        ownerAdvice:
          context === 'play'
            ? 'עקבו אחרי שפת הגוף (זנב משוחרר ואוזניים רפויות) כדי לוודא שהמשחק נשאר נעים.'
            : 'שמרו על מרחק בטוח, אל תגערו בכלב, והרחיקו בעדינות את הגורם המאיים.',
      };
    }

    // High-pitched sustained whine / request (gradual attack, rising or modulated pitch)
    if (pitch >= 460 && burstCount <= 2 && durationMs >= 800 && attackSharpness === 'הדרגתי') {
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
        emotion: pitchContour === 'עולה' ? 'בקשה דחופה' : 'כמיהה לתשומת לב',
        emotionTone: 'need',
        confidence: 92,
        explanation: `יבבה מתמשכת בתדר יסודי ${pitch}Hz עם פתיחה הדרגתית ומתאר טון ${pitchContour} מעידה על בקשה או צורך פיזי.`,
        ownerAdvice:
          'בדקו אם הגיע זמן הטיול, המים או האוכל. אם הכל תקין, המתינו לרגע של שקט לפני מתן תשומת לב.',
      };
    }

    // Fast high-pitched multiple barks -> happy / excited
    if (pitch >= 380 && burstCount >= 3 && cadenceLabel === 'מהיר' && attackSharpness === 'חד') {
      return {
        hebrewQuote:
          context === 'door'
            ? 'יש!! הגעת הביתה! כל כך חיכיתי לך!'
            : 'איזה כיף! בוא נשחק עכשיו, אני מלא באנרגיה!',
        emotion: 'שמחה והתרגשות',
        emotionTone: 'happy',
        confidence: 93,
        explanation: `${burstCount} נביחות קצרות וחדות בקצב מהיר (${pitch}Hz) מאפיינות התרגשות חיובית וציפייה.`,
        ownerAdvice: 'זה זמן מעולה למשחק קצר, ליטוף או תרגול פקודה מהנה לניתוב האנרגיה.',
      };
    }

    // Sharp mid-low multiple barks -> alert / territorial
    if (burstCount >= 2 || (attackSharpness === 'חד' && rmsEnergy >= 0.3)) {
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
        confidence: 90,
        explanation: `נמדדו ${burstCount} פרצי נביחה תקיפים בפתיחה חדה, תדר ${pitch}Hz ומתאר טון ${pitchContour}.`,
        ownerAdvice:
          'גשו לבדוק מה עורר את תשומת הלב, אמרו "הכול בסדר" בקול רגוע והסיטו את המיקוד לפקודה מוכרת.',
      };
    }

    return {
      hebrewQuote: 'היי, אני כאן! רק בודק שאתם שמים לב אליי.',
      emotion: 'סקרנות ופנייה',
      emotionTone: 'playful',
      confidence: 82,
      explanation: `נביחה בודדת ומתונה (${pitch}Hz) המשמשת לרוב כ"קריאת כיוון" או הזמנה לאינטראקציה.`,
      ownerAdvice: 'הביטו לכיוון שאליו הכלב מסתכל כדי להבין מה מושך את סקרנותו.',
    };
  }

  if (animal === 'cat') {
    if ((pitch >= 520 || pitchContour === 'מתחלף') && (burstCount >= 2 || durationMs > 900)) {
      return {
        hebrewQuote:
          context === 'food'
            ? 'הקערה ריקה כבר דקה שלמה! הגשה מיידית בבקשה.'
            : 'תפתחו לי את הדלת או תנו לי יחס — עכשיו!',
        emotion: 'דרישה נחרצת',
        emotionTone: 'need',
        confidence: 90,
        explanation: `יללה מלודית בתדר ${pitch}Hz עם מתאר טון ${pitchContour} מעידה על בקשה ברורה או חוסר סבלנות.`,
        ownerAdvice: 'בדקו מזון, מים נקיים או דלת סגורה שהחתול רגיל לעבור דרכה.',
      };
    }

    if (pitch < 280) {
      return {
        hebrewQuote: 'נעים לי ורגוע… או שמשהו קצת מציק לי כרגע.',
        emotion: 'שלווה / גרגור',
        emotionTone: 'calm',
        confidence: 84,
        explanation: `קול בתדר נמוך (${pitch}Hz) ללא פרצים חדים אופייני לגרגור עמוק או מלמול רגוע.`,
        ownerAdvice: 'שימו לב אם הגוף רפוי וממצמץ באיטיות (סימן לאהבה) או מתוח.',
      };
    }

    return {
      hebrewQuote: 'שלום לך! שמתי לב אליך, מה קורה בבית?',
      emotion: 'ברכה וסקרנות',
      emotionTone: 'happy',
      confidence: 87,
      explanation: `יללה מתונה (${pitch}Hz) היא הדרך הקלאסית של חתולים לברך בני אדם.`,
      ownerAdvice: 'החזירו דיבור רך או הושיטו יד להרחה ולליטוף קל באזור הלחיים.',
    };
  }

  if (animal === 'horse') {
    if (pitch >= 450 && pitchContour === 'יורד') {
      return {
        hebrewQuote:
          context === 'food'
            ? 'אני מריח את האוכל מתקרב! קדימה, אני מוכן!'
            : 'היי! איפה כולם? אני קורא לעדר או מברך אתכם מרחוק!',
        emotion: 'צהלת קשר והתרגשות',
        emotionTone: 'happy',
        confidence: 91,
        explanation: `צהלה קלאסית המתחילה בתדר גבוה (${pitch}Hz) ויורדת בהדרגה — משמשת לקריאה מרחוק או התרגשות.`,
        ownerAdvice: 'התקרבו בשדה הראייה של הסוס, דברו בקול רגוע והציעו ליטוף על הצוואר.',
      };
    }
    return {
      hebrewQuote: 'אני דרוך ובודק מה זז שם באופק… הכול בשליטה?',
      emotion: 'דריכות / נחירה',
      emotionTone: 'alert',
      confidence: 85,
      explanation: `צליל קצר בתדר ${pitch}Hz עם חספוס קולי אופייני לנחירה או אזהרה קלה אצל סוסים.`,
      ownerAdvice: 'בדקו אם יש תנועה מפתיעה בסביבה ושמרו על נוכחות יציבה ורגועה.',
    };
  }

  if (animal === 'cow') {
    return {
      hebrewQuote:
        context === 'food'
          ? 'הגיע הזמן לחציר הטרי! אל תשכחו אותי כאן.'
          : 'אני קוראת לעדר או מסמנת שאני כאן וזקוקה לתשומת לב.',
      emotion: pitchContour === 'עולה' ? 'חיפוש וקריאה' : 'בקשה רגועה',
      emotionTone: 'need',
      confidence: 89,
      explanation: `געייה עמוקה וממושכת בתדר יסודי נמוך (${pitch}Hz) ובפתיחה הדרגתית, אופיינית לתקשורת מרעה או בקשת מזון.`,
      ownerAdvice: 'ודאו גישה למים נקיים, צל ומזון, ובדקו שהפרה אינה מופרדת מהעדר.',
    };
  }

  if (animal === 'sheep') {
    return {
      hebrewQuote:
        burstCount >= 2
          ? 'היי! אל תתרחקו ממני, חכו לי!'
          : 'אני בודקת שהלהקה איתי ושהכול בסדר בסביבה.',
      emotion: 'קריאת להקה / דריכות קלה',
      emotionTone: burstCount >= 2 ? 'anxious' : 'calm',
      confidence: 87,
      explanation: `פעייה רוטטת בתדר בינוני (${pitch}Hz) משמשת כבשים ועיזים לשמירה על קשר עין ושמיעה עם הלהקה.`,
      ownerAdvice: 'הגיבו בקול מרגיע וודאו שהחיה רואה את שאר הלהקה או את המטפל.',
    };
  }

  // Bird
  if (burstCount >= 3 || cadenceLabel === 'מהיר') {
    return {
      hebrewQuote: 'בוקר טוב עולם! יש פה המון אנרגיה וחדשות לספר!',
      emotion: 'עליזות ותקשורת',
      emotionTone: 'happy',
      confidence: 90,
      explanation: `רצף ציוצים מהיר (${burstCount} פולסים) בתדר גבוה (${pitch}Hz) אופייני לשירה חברתית והתרגשות.`,
      ownerAdvice: 'דברו או שרקו בחזרה בקצב דומה — ציפורים אוהבות תגובה קולית.',
    };
  }

  return {
    hebrewQuote: 'אני בודק מי נמצא בסביבה, הכל שקט כאן?',
    emotion: 'קריאת קשר',
    emotionTone: 'calm',
    confidence: 84,
    explanation: `ציוץ בודד וחד בתדר ${pitch}Hz משמש כ"קריאת קשר" לוודא שהלהקה (או אתם) בסביבה.`,
    ownerAdvice: 'שריקה קצרה חזרה תרגיע את הציפור ותאשר לה שאתם באזור.',
  };
}
