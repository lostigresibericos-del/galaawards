import { GoogleGenAI, Modality, Type } from '@google/genai';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, NARRATOR_AUDIO_DIR } from './db.ts';

export type NarratorVoiceId = 'male_charon' | 'male_fenrir' | 'female_kore' | 'female_zephyr';
export type NarratorPhase =
  | 'intro'
  | 'nominees_lead'
  | 'nominee'
  | 'nominees_outro'
  | 'suspense'
  | 'winner'
  | 'reasons'
  | 'closing';

export interface VoicePresetMeta {
  id: NarratorVoiceId;
  prebuiltVoice: 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr';
  gender: 'male' | 'female';
  label: string;
  personaHint: string;
}

export const VOICE_PRESETS: Record<NarratorVoiceId, VoicePresetMeta> = {
  male_charon: {
    id: 'male_charon',
    prebuiltVoice: 'Charon',
    gender: 'male',
    label: 'Presentador Clásico · Voz cálida y grave (Castellano)',
    personaHint:
      'Adult male gala host from Madrid, Spain (Castilian Spanish es-ES accent, clear ceceo/distinción, warm baritone timbre, calm natural stage breathing and conversational authority, never robotic, never radio-ad announcer).',
  },
  male_fenrir: {
    id: 'male_fenrir',
    prebuiltVoice: 'Fenrir',
    gender: 'male',
    label: 'Presentador Dinámico · Voz firme y cercana (Castellano)',
    personaHint:
      'Adult male awards host from Spain (Castilian Spanish es-ES accent, resonant warm voice, natural human pauses and authentic live theater warmth, never overly theatrical or synthetic).',
  },
  female_kore: {
    id: 'female_kore',
    prebuiltVoice: 'Kore',
    gender: 'female',
    label: 'Presentadora Estelar · Voz cálida y elegante (Castellano)',
    personaHint:
      'Adult female gala presenter from Spain (Castilian Spanish es-ES accent, warm poised vocal resonance, expressive natural phrasing and elegant theater cadence, never robotic).',
  },
  female_zephyr: {
    id: 'female_zephyr',
    prebuiltVoice: 'Zephyr',
    gender: 'female',
    label: 'Presentadora Cercana · Voz luminosa y expresiva (Castellano)',
    personaHint:
      'Adult female ceremony host from Spain (Castilian Spanish es-ES accent, engaging warm tone, natural conversational rhythm and live audience warmth).',
  },
};

export function normalizeVoiceId(raw: unknown): NarratorVoiceId {
  if (typeof raw === 'string' && raw in VOICE_PRESETS) {
    return raw as NarratorVoiceId;
  }
  return 'male_charon';
}

const USER_AGENT_HEADERS = {
  'User-Agent': 'aistudio-build',
};

function getAiClients(): { ai: GoogleGenAI; ttsAi: GoogleGenAI } | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    ai: new GoogleGenAI({
      apiKey,
      httpOptions: { headers: USER_AGENT_HEADERS },
    }),
    // speechMetadata & speechConfig require v1beta on @google/genai >= 3.0.0
    ttsAi: new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADERS },
    }),
  };
}

const cachedClients = getAiClients();

function getOrCreateClients(): { ai: GoogleGenAI; ttsAi: GoogleGenAI } | null {
  if (cachedClients) return cachedClients;
  return getAiClients();
}

export interface CategoryScriptInput {
  galaName: string;
  categoryId: string;
  categoryName: string;
  categoryDescription: string;
  nominees: string[];
  winners: string[];
  hasOfficialTie: boolean;
  isUnanimous: boolean;
  winnerReasons: string[];
  canRevealWinners: boolean;
  categoryIndex: number;
  totalCategories: number;
  nextCategoryName?: string;
}

export interface GeneratedCategoryScript {
  introText: string;
  nomineesLeadText: string;
  nomineeLines: { name: string; text: string }[];
  nomineesOutroText: string;
  suspenseText: string;
  winnerText: string;
  reasonsText: string;
  closingText: string;
}

export function computeCategoryDataHash(input: CategoryScriptInput): string {
  const payload = JSON.stringify({
    galaName: input.galaName,
    categoryName: input.categoryName,
    categoryDescription: input.categoryDescription,
    nominees: input.nominees,
    winners: input.canRevealWinners ? input.winners : [],
    hasOfficialTie: input.canRevealWinners ? input.hasOfficialTie : false,
    isUnanimous: input.canRevealWinners ? input.isUnanimous : false,
    winnerReasons: input.canRevealWinners ? input.winnerReasons.slice(0, 3) : [],
    canRevealWinners: input.canRevealWinners,
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 24);
}

export function buildFallbackScript(input: CategoryScriptInput): GeneratedCategoryScript {
  const descClean = input.categoryDescription.trim();
  const introOpenings = [
    `Llegamos a una categoría muy especial esta noche: ${input.categoryName}.`,
    `Continuamos la gala con un galardón muy esperado: ${input.categoryName}.`,
    `Es el turno de presentar el premio a ${input.categoryName}.`,
    `Subimos la emoción en la sala para anunciar ${input.categoryName}.`,
  ];
  const introBase = introOpenings[input.categoryIndex % introOpenings.length];
  const introText = descClean ? `${introBase} ${descClean}` : introBase;

  const nomineesLeadText = 'Los nominados en esta categoría son...';
  const nomineeLines = input.nominees.map((name) => ({
    name,
    text: `${name}.`,
  }));
  const nomineesOutroText =
    'Estos son nuestros nominados. Pero solamente uno de ellos se llevará el reconocimiento esta noche.';

  const suspenseTemplates = [
    `Y el premio a ${input.categoryName} es para...`,
    `Ha llegado la hora de abrir el sobre. El ganador de ${input.categoryName} es...`,
    `Todo decidido en las votaciones. El galardón a ${input.categoryName} se lo lleva...`,
  ];
  const suspenseText = suspenseTemplates[input.categoryIndex % suspenseTemplates.length];

  let winnerText = '';
  let reasonsText = '';
  if (input.canRevealWinners && input.winners.length > 0) {
    if (input.hasOfficialTie && input.winners.length > 1) {
      const joined =
        input.winners.slice(0, -1).join(', ') + ' y ' + input.winners[input.winners.length - 1];
      winnerText = `¡Tenemos empate oficial! ¡¡¡${joined}!!! ¡Muchísimas felicidades a los dos!`;
    } else if (input.isUnanimous) {
      winnerText = `¡Por unanimidad absoluta! ¡¡¡${input.winners[0]}!!! ¡Enhorabuena!`;
    } else {
      winnerText = `¡¡¡${input.winners[0]}!!! ¡Muchas felicidades! Un merecidísimo aplauso para ${input.winners[0]}.`;
    }

    if (input.winnerReasons.length > 0) {
      const topReasons = input.winnerReasons.slice(0, 2).join(' ');
      reasonsText = `Quienes han votado por este premio han dejado estos motivos: ${topReasons}`;
    }
  }

  const closingText = input.nextCategoryName
    ? `Muchas felicidades de nuevo. Qué bonito momento acabamos de vivir. Pasamos ahora a nuestra siguiente categoría.`
    : `¡Qué gran broche final para nuestra gala! Enhorabuena a todos los premiados y gracias por acompañarnos esta noche.`;

  return {
    introText,
    nomineesLeadText,
    nomineeLines,
    nomineesOutroText,
    suspenseText,
    winnerText,
    reasonsText,
    closingText,
  };
}

export async function generateCategoryScriptWithAI(
  input: CategoryScriptInput
): Promise<GeneratedCategoryScript> {
  const fallback = buildFallbackScript(input);
  const clients = getOrCreateClients();
  if (!clients) {
    return fallback;
  }

  const reasonsSample = input.canRevealWinners ? input.winnerReasons.slice(0, 3) : [];
  const prompt = `Eres el guionista principal de una ceremonia elegante y cercana de premios en directo en España ("GALA AWARDS").
Redacta el guion hablado para un presentador humano adulto de habla castellana (español de España).

DATOS REALES DE ESTA CATEGORÍA (PROHIBIDO INVENTAR NOMBRES, VOTOS, CIFRAS O ANÉCDOTAS QUE NO ESTÉN AQUÍ):
- Nombre de la gala: "${input.galaName}"
- Categoría (${input.categoryIndex + 1} de ${input.totalCategories}): "${input.categoryName}"
- Descripción real: "${input.categoryDescription || 'Sin descripción adicional.'}"
- Nominados reales (en orden de aparición): ${JSON.stringify(input.nominees)}
- Resultados revelables ahora: ${input.canRevealWinners ? 'SÍ' : 'NO (votación aún abierta, deja winnerText y reasonsText vacíos "")'}
${input.canRevealWinners ? `- Ganador(es) oficial(es): ${JSON.stringify(input.winners)}` : ''}
${input.canRevealWinners ? `- Empate oficial: ${input.hasOfficialTie ? 'Sí' : 'No'}` : ''}
${input.canRevealWinners ? `- Victoria unánime: ${input.isUnanimous ? 'Sí' : 'No'}` : ''}
${input.canRevealWinners && reasonsSample.length > 0 ? `- Motivos anónimos reales dejados para el ganador: ${JSON.stringify(reasonsSample)}` : '- Motivos anónimos disponibles: Ninguno'}
- Siguiente categoría tras esta: ${input.nextCategoryName ? `"${input.nextCategoryName}"` : 'Ninguna (cierre final de gala)'}

REGLAS ESTRICTAS:
1. Español de España natural, cálido, humano, elegante y cercano (nada de español latino, nada de tono robótico ni de anuncio publicitario).
2. Adapta sutilmente el tono al título/descripción de la categoría (solemne si es emotiva, cómplice y divertida si es de humor o anécdota, con tacto si es de salseo o decepción sin faltar al respeto).
3. NO repitas clichés ni muletillas idénticas al inicio. Usa frases concisas y naturales para locutar en voz alta.
4. CRÍTICO: NUNCA menciones ni anuncies un segundo puesto ni un tercer puesto. Solo se presentan los nominados y se anuncia al ganador.
5. Para cada nominado en "nomineeLines", devuelve exactamente el mismo orden y nombre real con una breve frase natural de presentación (1-5 palabras máximo, p. ej. "Marcos Vidal.", "Y también, Lucía Serrano.").
6. Para "nomineesOutroText", usa una variación natural equivalente a: "Estos son nuestros nominados. Pero solamente uno de ellos se llevará el reconocimiento esta noche."
7. Para "suspenseText", crea un breve momento de suspense que termine preparando el nombre sin revelarlo todavía (p. ej. "Y el premio a ${input.categoryName} es para...").
8. ${input.canRevealWinners ? 'Para "winnerText", anuncia con emoción auténtica y cálida al ganador oficial usando su nombre exacto.' : 'Deja "winnerText" y "reasonsText" como cadena vacía "".'}
9. ${input.canRevealWinners && reasonsSample.length > 0 ? 'Para "reasonsText", introduce brevemente los motivos reales sin inventar nada adicional.' : 'Si no hay motivos reales, deja "reasonsText" como cadena vacía "".'}
10. Para "closingText", incluye un cierre breve y natural tras los aplausos para dar paso al siguiente momento sin anunciar al siguiente ganador.`;

  try {
    const response = await clients.ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        temperature: 0.7,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            introText: { type: Type.STRING },
            nomineesLeadText: { type: Type.STRING },
            nomineeCallouts: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            nomineesOutroText: { type: Type.STRING },
            suspenseText: { type: Type.STRING },
            winnerText: { type: Type.STRING },
            reasonsText: { type: Type.STRING },
            closingText: { type: Type.STRING },
          },
          required: [
            'introText',
            'nomineesLeadText',
            'nomineeCallouts',
            'nomineesOutroText',
            'suspenseText',
            'winnerText',
            'reasonsText',
            'closingText',
          ],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}') as {
      introText?: string;
      nomineesLeadText?: string;
      nomineeCallouts?: string[];
      nomineesOutroText?: string;
      suspenseText?: string;
      winnerText?: string;
      reasonsText?: string;
      closingText?: string;
    };

    const nomineeLines = input.nominees.map((nomName, idx) => {
      const candidate = parsed.nomineeCallouts?.[idx]?.trim();
      const safeLine =
        candidate && candidate.toLowerCase().includes(nomName.toLowerCase())
          ? candidate.slice(0, 120)
          : `${nomName}.`;
      return { name: nomName, text: safeLine };
    });

    const winnerText =
      input.canRevealWinners && input.winners.length > 0
        ? (parsed.winnerText || fallback.winnerText).trim().slice(0, 320)
        : '';

    const reasonsText =
      input.canRevealWinners && input.winnerReasons.length > 0
        ? (parsed.reasonsText || fallback.reasonsText).trim().slice(0, 420)
        : '';

    return {
      introText: (parsed.introText || fallback.introText).trim().slice(0, 420),
      nomineesLeadText: (parsed.nomineesLeadText || fallback.nomineesLeadText).trim().slice(0, 220),
      nomineeLines,
      nomineesOutroText: (parsed.nomineesOutroText || fallback.nomineesOutroText).trim().slice(0, 260),
      suspenseText: (parsed.suspenseText || fallback.suspenseText).trim().slice(0, 260),
      winnerText,
      reasonsText,
      closingText: (parsed.closingText || fallback.closingText).trim().slice(0, 300),
    };
  } catch (err) {
    console.warn('Gemini script generation failed, using deterministic fallback:', err);
    return fallback;
  }
}

function buildSpeechStyle(voice: VoicePresetMeta, phase: NarratorPhase): string {
  const base = voice.personaHint;
  switch (phase) {
    case 'intro':
      return `${base} Speak with warm composure, clear pacing, and welcoming stage elegance.`;
    case 'nominees_lead':
      return `${base} Speak steadily and clearly, setting up the list of nominees in front of the live audience.`;
    case 'nominee':
      return `${base} Announce the nominee's name clearly and warmly with natural stage poise, slight pause at the end.`;
    case 'nominees_outro':
      return `${base} Measured, intriguing delivery with a natural micro-pause before the final phrase.`;
    case 'suspense':
      return `${base} Lower the pacing slightly, build genuine gentle anticipation and stage tension before the pause at the end.`;
    case 'winner':
      return `${base} Genuine burst of warm joy and celebration as if opening the winning envelope live on stage, uplifting and sincere without sounding like an advertisement.`;
    case 'reasons':
      return `${base} Warm, appreciative, conversational reading of audience comments with a smile in the voice.`;
    case 'closing':
      return `${base} Warm, appreciative closing over fading applause, smooth transition to the rest of the evening.`;
  }
}

export function computeClipContentHash(
  voiceId: NarratorVoiceId,
  phase: NarratorPhase,
  text: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${voiceId}|${phase}|${text.trim()}`)
    .digest('hex')
    .slice(0, 32);
}

type TtsModelName =
  | 'gemini-3.8-flash-tts'
  | 'gemini-3.8-flash-lite-tts'
  | 'gemini-3.1-flash-tts-preview'
  | 'gemini-2.5-flash-preview-tts'
  | 'gemini-2.5-pro-preview-tts';

const TTS_MODEL_ORDER: TtsModelName[] = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts',
];

const SUPPORTS_SPEECH_METADATA = new Set<TtsModelName>([
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
]);

const ttsModelCooldownUntil = new Map<TtsModelName, number>();

function isWavBuffer(buf: Buffer): boolean {
  return (
    buf.length > 44 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

function ensureWavBuffer(rawBuffer: Buffer, mimeType?: string): Buffer {
  if (isWavBuffer(rawBuffer)) {
    return rawBuffer;
  }

  // Fallback models (gemini-3.1-flash-tts-preview, gemini-2.5-*-preview-tts) output raw L16 PCM
  const rateMatch = mimeType?.match(/(?:rate|sample_rate)=(\d+)/i);
  const channelsMatch = mimeType?.match(/channels=(\d+)/i);
  const sampleRate = rateMatch ? Math.max(8000, Number(rateMatch[1])) : 24000;
  const numChannels = channelsMatch ? Math.max(1, Math.min(2, Number(channelsMatch[1]))) : 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = rawBuffer.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, rawBuffer]);
}

export function isFileValidWavOnDisk(filePath: string): boolean {
  if (!filePath.startsWith(NARRATOR_AUDIO_DIR + path.sep) || !fs.existsSync(filePath)) {
    return false;
  }
  try {
    const stat = fs.statSync(filePath);
    if (stat.size <= 44) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const head = Buffer.alloc(12);
      const bytesRead = fs.readSync(fd, head, 0, 12, 0);
      return (
        bytesRead === 12 &&
        head.subarray(0, 4).toString('ascii') === 'RIFF' &&
        head.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function classifyAndRecordModelCooldown(modelName: TtsModelName, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  const isQuotaOrRate =
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate');

  if (isQuotaOrRate) {
    const isDaily =
      lower.includes('perday') ||
      lower.includes('requestsperday') ||
      lower.includes('exceeded your current quota');
    // Bench daily-exhausted models for 20 min, short RPM bursts for 20s
    ttsModelCooldownUntil.set(modelName, Date.now() + (isDaily ? 20 * 60 * 1000 : 20 * 1000));
    return;
  }

  if (
    lower.includes('404') ||
    lower.includes('not_found') ||
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('400') ||
    lower.includes('invalid_argument')
  ) {
    ttsModelCooldownUntil.set(modelName, Date.now() + 60 * 60 * 1000);
  }
}

export async function synthesizeAndCacheWavClip(params: {
  text: string;
  voiceId: NarratorVoiceId;
  phase: NarratorPhase;
}): Promise<{ filename: string; audioUrl: string; contentHash: string }> {
  const cleanText = params.text.trim();
  if (!cleanText) {
    throw new Error('El texto del clip está vacío.');
  }

  const voice = VOICE_PRESETS[normalizeVoiceId(params.voiceId)];
  const contentHash = computeClipContentHash(voice.id, params.phase, cleanText);

  // Check if an identical valid WAV clip already exists in DB & on disk (reuses unchanged audio!)
  const existingReady = db
    .prepare(
      `SELECT filename FROM ceremony_audio_clips
       WHERE content_hash = ? AND status = 'ready' AND filename != ''
       LIMIT 1`
    )
    .get(contentHash) as { filename: string } | undefined;

  if (existingReady?.filename) {
    const resolved = path.resolve(NARRATOR_AUDIO_DIR, existingReady.filename);
    if (isFileValidWavOnDisk(resolved)) {
      return {
        filename: existingReady.filename,
        audioUrl: `/api/narrator-audio/${existingReady.filename}`,
        contentHash,
      };
    }
  }

  const deterministicFilename = `gala_${contentHash}.wav`;
  const deterministicTarget = path.resolve(NARRATOR_AUDIO_DIR, deterministicFilename);
  if (isFileValidWavOnDisk(deterministicTarget)) {
    return {
      filename: deterministicFilename,
      audioUrl: `/api/narrator-audio/${deterministicFilename}`,
      contentHash,
    };
  }

  const clients = getOrCreateClients();
  if (!clients) {
    throw new Error('No hay una clave GEMINI_API_KEY configurada en el servidor para sintetizar voz.');
  }

  const styleInstruction = buildSpeechStyle(voice, params.phase);
  // Subtle natural breath cue only for longer phrases on flagship 3.8 TTS
  const spokenText = params.phase === 'suspense' ? `<breath> ${cleanText}` : cleanText;

  const callTtsModel = async (modelName: TtsModelName): Promise<Buffer> => {
    const useSpeechMeta = SUPPORTS_SPEECH_METADATA.has(modelName);
    const part: Record<string, unknown> = useSpeechMeta
      ? {
          text: modelName === 'gemini-3.8-flash-lite-tts' ? cleanText : spokenText,
          speechMetadata: { style: styleInstruction },
        }
      : { text: cleanText };

    const response = await clients.ttsAi.models.generateContent({
      model: modelName,
      contents: [
        {
          role: 'user',
          parts: [part],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voice.prebuiltVoice,
            },
          },
        },
      },
    });
    const inlinePart = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    const base64Audio = inlinePart?.data;
    if (!base64Audio) {
      throw new Error(`El modelo ${modelName} no devolvió audio.`);
    }
    const rawBuf = Buffer.from(base64Audio, 'base64');
    return ensureWavBuffer(rawBuf, inlinePart?.mimeType);
  };

  const attemptModels = async (): Promise<{ buf: Buffer | null; lastErr: unknown }> => {
    const now = Date.now();
    const candidates = TTS_MODEL_ORDER.filter((m) => (ttsModelCooldownUntil.get(m) ?? 0) <= now);
    let buf: Buffer | null = null;
    let lastErr: unknown = null;
    for (const modelName of candidates) {
      try {
        buf = await callTtsModel(modelName);
        return { buf, lastErr: null };
      } catch (err) {
        lastErr = err;
        classifyAndRecordModelCooldown(modelName, err);
        console.warn(
          `TTS model ${modelName} failed, cascading:`,
          err instanceof Error ? err.message.slice(0, 180) : err
        );
      }
    }
    return { buf, lastErr };
  };

  let { buf: wavBuffer, lastErr: lastError } = await attemptModels();

  // If all models paused ONLY on a short per-minute RPM limit (<= 25s), wait once and retry cleanly
  if (!wavBuffer) {
    const now = Date.now();
    let earliestReady = Infinity;
    for (const m of TTS_MODEL_ORDER) {
      const until = ttsModelCooldownUntil.get(m) ?? 0;
      if (until < earliestReady) earliestReady = until;
    }
    const waitMs = earliestReady - now;
    if (waitMs > 0 && waitMs <= 25_000) {
      await new Promise((r) => setTimeout(r, waitMs + 500));
      const retryRes = await attemptModels();
      wavBuffer = retryRes.buf;
      if (retryRes.lastErr) lastError = retryRes.lastErr;
    }
  }

  // Fallback to Gemini Live Native Audio cascade when unary TTS models exhaust quota
  if (!wavBuffer) {
    try {
      wavBuffer = await synthesizeWithGeminiLiveCascade({
        ttsAi: clients.ttsAi,
        voice,
        phase: params.phase,
        cleanText,
      });
    } catch (liveErr) {
      lastError = liveErr;
      console.warn(
        'Gemini Live audio synthesis cascade failed:',
        liveErr instanceof Error ? liveErr.message.slice(0, 180) : liveErr
      );
    }
  }

  if (!wavBuffer) {
    const allInLongCooldown = TTS_MODEL_ORDER.every(
      (m) => (ttsModelCooldownUntil.get(m) ?? 0) > Date.now()
    );
    if (allInLongCooldown && !lastError) {
      throw new Error(
        'La cuota temporal de voz Gemini está agotada en este momento. Inténtalo de nuevo en unos minutos.'
      );
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('No se pudo sintetizar la voz del presentador.');
  }

  if (wavBuffer.length <= 44) {
    throw new Error('El archivo de audio generado está vacío.');
  }

  const tmpTarget = `${deterministicTarget}.tmp`;
  fs.writeFileSync(tmpTarget, wavBuffer);
  fs.renameSync(tmpTarget, deterministicTarget);

  return {
    filename: deterministicFilename,
    audioUrl: `/api/narrator-audio/${deterministicFilename}`,
    contentHash,
  };
}

type LiveAudioModelName =
  | 'gemini-4-live'
  | 'gemini-3.8-live'
  | 'gemini-2.5-flash-native-audio-preview-12-2025';

const LIVE_MODEL_ORDER: LiveAudioModelName[] = [
  'gemini-4-live',
  'gemini-3.8-live',
  'gemini-2.5-flash-native-audio-preview-12-2025',
];

const liveModelCooldownUntil = new Map<LiveAudioModelName, number>();

async function synthesizeWithGeminiLiveSingle(params: {
  ttsAi: GoogleGenAI;
  model: LiveAudioModelName;
  voice: VoicePresetMeta;
  phase: NarratorPhase;
  cleanText: string;
}): Promise<Buffer> {
  const { ttsAi, model, voice, phase, cleanText } = params;
  const styleHint = buildSpeechStyle(voice, phase);
  const pcmChunks: Buffer[] = [];
  let finished = false;
  let resolveTurn: (() => void) | null = null;
  let rejectTurn: ((err: Error) => void) | null = null;

  const turnDone = new Promise<void>((resolve, reject) => {
    resolveTurn = resolve;
    rejectTurn = reject;
  });

  const timeoutHandle = setTimeout(() => {
    if (!finished) {
      finished = true;
      rejectTurn?.(new Error(`Tiempo de espera agotado en ${model}.`));
    }
  }, 24_000);

  const session = await ttsAi.live.connect({
    model,
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: voice.prebuiltVoice,
          },
        },
      },
      systemInstruction:
        `You are a pure verbatim speech synthesizer acting as an awards gala presenter (${styleHint}). ` +
        `Strictly speak ONLY the exact Castilian Spanish (es-ES) text provided by the user. ` +
        `Never converse, never reply, never explain, never add or omit words.`,
    },
    callbacks: {
      onmessage: (msg) => {
        for (const part of msg.serverContent?.modelTurn?.parts ?? []) {
          if (part.inlineData?.data) {
            pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
          }
        }
        if (msg.serverContent?.turnComplete && !finished) {
          finished = true;
          resolveTurn?.();
        }
      },
      onerror: (err) => {
        if (!finished) {
          finished = true;
          rejectTurn?.(new Error(err instanceof Error ? err.message : `Error en ${model}`));
        }
      },
      onclose: () => {
        if (!finished) {
          finished = true;
          if (pcmChunks.length > 0) {
            resolveTurn?.();
          } else {
            rejectTurn?.(new Error(`Conexión cerrada sin audio en ${model}.`));
          }
        }
      },
    },
  });

  try {
    session.sendClientContent({
      turns: [
        {
          role: 'user',
          parts: [
            {
              text: `Read verbatim in Castilian Spanish without any extra words:\n${cleanText}`,
            },
          ],
        },
      ],
      turnComplete: true,
    });

    await turnDone;
  } finally {
    clearTimeout(timeoutHandle);
    try {
      session.close();
    } catch {
      // ignore close cleanup errors
    }
  }

  const rawPcm = Buffer.concat(pcmChunks);
  if (rawPcm.length === 0) {
    throw new Error(`${model} no devolvió datos de audio.`);
  }
  return ensureWavBuffer(rawPcm, 'audio/pcm;rate=24000;channels=1');
}

async function synthesizeWithGeminiLiveCascade(params: {
  ttsAi: GoogleGenAI;
  voice: VoicePresetMeta;
  phase: NarratorPhase;
  cleanText: string;
}): Promise<Buffer> {
  const now = Date.now();
  const candidates = LIVE_MODEL_ORDER.filter((m) => (liveModelCooldownUntil.get(m) ?? 0) <= now);
  const modelsToTry = candidates.length > 0 ? candidates : LIVE_MODEL_ORDER;

  let lastErr: unknown = null;
  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await synthesizeWithGeminiLiveSingle({ ...params, model });
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
        const isQuota =
          msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota');
        const isFatalModel =
          msg.includes('404') || msg.includes('not_found') || msg.includes('invalid_argument');
        if (isQuota) {
          const isDaily = msg.includes('perday') || msg.includes('requestsperday');
          liveModelCooldownUntil.set(model, Date.now() + (isDaily ? 20 * 60 * 1000 : 18 * 1000));
          break; // cascade immediately to next live model
        }
        if (isFatalModel) {
          liveModelCooldownUntil.set(model, Date.now() + 60 * 60 * 1000);
          break;
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('No se pudo generar el audio con los modelos Live.');
}

import { DEMO_CATEGORY_SEEDS, DEMO_GALA_NAME } from '../src/lib/demoDefinitions.ts';

export async function generateSamplePresenterSequence(voiceId: NarratorVoiceId): Promise<{
  voiceId: NarratorVoiceId;
  categoryName: string;
  nominees: string[];
  winnerName: string;
  clips: { phase: string; label: string; text: string; audioUrl: string }[];
}> {
  const normalized = normalizeVoiceId(voiceId);
  const sampleItems: {
    phase: NarratorPhase;
    label: string;
    text: string;
  }[] = [
    {
      phase: 'intro',
      label: 'Presentación de categoría',
      text: 'Bienvenidos a esta demostración en directo. Presentamos ahora una de las categorías más comentadas de la noche: Mejor Anécdota de Viaje.',
    },
    {
      phase: 'nominees_lead',
      label: 'Presentación de nominados',
      text: 'Los nominados en esta categoría son... Carlos... Laura... y Sergio. Estos son nuestros nominados, pero solamente uno se llevará el premio.',
    },
    {
      phase: 'suspense',
      label: 'Momento de suspense',
      text: 'Y el premio a Mejor Anécdota de Viaje es para...',
    },
    {
      phase: 'winner',
      label: 'Anuncio del ganador',
      text: '¡¡¡Laura!!! ¡Muchísimas felicidades, Laura! Un fuerte aplauso en toda la sala.',
    },
  ];

  const results: { phase: string; label: string; text: string; audioUrl: string }[] = [];
  for (const item of sampleItems) {
    const synthesized = await synthesizeAndCacheWavClip({
      text: item.text,
      voiceId: normalized,
      phase: item.phase,
    });
    results.push({
      phase: item.phase,
      label: item.label,
      text: item.text,
      audioUrl: synthesized.audioUrl,
    });
  }

  return {
    voiceId: normalized,
    categoryName: 'Mejor Anécdota de Viaje (Prueba)',
    nominees: ['Carlos', 'Laura', 'Sergio'],
    winnerName: 'Laura',
    clips: results,
  };
}

export interface DemoNarratorClip {
  clipKey: string;
  categoryId: string;
  phase: NarratorPhase;
  nomineeIndex: number;
  text: string;
  voiceId: NarratorVoiceId;
  audioUrl: string;
  status: 'pending' | 'ready' | 'error';
  errorMessage?: string;
}

export interface DemoNarratorScript {
  categoryId: string;
  categoryName: string;
  introText: string;
  nomineesLeadText: string;
  nomineeLines: { name: string; text: string }[];
  nomineesOutroText: string;
  suspenseText: string;
  winnerText: string;
  reasonsText: string;
  closingText: string;
  manuallyEdited: boolean;
  isOutdated: boolean;
  resultsLocked: boolean;
  clips: DemoNarratorClip[];
}

export interface DemoNarratorBundleResult {
  voiceId: NarratorVoiceId;
  scriptsByCatId: Record<string, DemoNarratorScript>;
  summary: {
    totalClips: number;
    readyClips: number;
    errorClips: number;
    pendingClips: number;
  };
}

interface CachedDemoFilePayload {
  voiceId: NarratorVoiceId;
  scriptHashes: Record<string, string>;
  scriptsByCatId: Record<string, DemoNarratorScript>;
}

const demoInFlightBuilds = new Map<NarratorVoiceId, Promise<DemoNarratorBundleResult>>();

function summarizeDemoScripts(scriptsByCatId: Record<string, DemoNarratorScript>) {
  let totalClips = 0;
  let readyClips = 0;
  let errorClips = 0;
  let pendingClips = 0;
  for (const script of Object.values(scriptsByCatId)) {
    for (const clip of script.clips) {
      totalClips++;
      if (clip.status === 'ready') readyClips++;
      else if (clip.status === 'error') errorClips++;
      else pendingClips++;
    }
  }
  return { totalClips, readyClips, errorClips, pendingClips };
}

function isWavUrlValidOnDisk(audioUrl: string): boolean {
  if (!audioUrl.startsWith('/api/narrator-audio/')) return false;
  const filename = audioUrl.slice('/api/narrator-audio/'.length);
  if (!/^[a-zA-Z0-9_-]+\.wav$/.test(filename)) return false;
  const target = path.resolve(NARRATOR_AUDIO_DIR, filename);
  return isFileValidWavOnDisk(target);
}

function buildDemoClipSpecs(script: GeneratedCategoryScript) {
  const specs: { clipKey: string; phase: NarratorPhase; nomineeIndex: number; text: string }[] = [];
  if (script.introText.trim()) {
    specs.push({ clipKey: 'intro', phase: 'intro', nomineeIndex: -1, text: script.introText.trim() });
  }
  if (script.nomineesLeadText.trim()) {
    specs.push({
      clipKey: 'nominees_lead',
      phase: 'nominees_lead',
      nomineeIndex: -1,
      text: script.nomineesLeadText.trim(),
    });
  }
  script.nomineeLines.forEach((nom, idx) => {
    if (nom.text.trim()) {
      specs.push({
        clipKey: `nominee_${idx}`,
        phase: 'nominee',
        nomineeIndex: idx,
        text: nom.text.trim(),
      });
    }
  });
  if (script.nomineesOutroText.trim()) {
    specs.push({
      clipKey: 'nominees_outro',
      phase: 'nominees_outro',
      nomineeIndex: -1,
      text: script.nomineesOutroText.trim(),
    });
  }
  if (script.suspenseText.trim()) {
    specs.push({
      clipKey: 'suspense',
      phase: 'suspense',
      nomineeIndex: -1,
      text: script.suspenseText.trim(),
    });
  }
  if (script.winnerText.trim()) {
    specs.push({
      clipKey: 'winner',
      phase: 'winner',
      nomineeIndex: -1,
      text: script.winnerText.trim(),
    });
  }
  if (script.reasonsText.trim()) {
    specs.push({
      clipKey: 'reasons',
      phase: 'reasons',
      nomineeIndex: -1,
      text: script.reasonsText.trim(),
    });
  }
  if (script.closingText.trim()) {
    specs.push({
      clipKey: 'closing',
      phase: 'closing',
      nomineeIndex: -1,
      text: script.closingText.trim(),
    });
  }
  return specs;
}

export async function getOrBuildDemoNarratorBundle(
  requestedVoiceId: NarratorVoiceId = 'male_charon'
): Promise<DemoNarratorBundleResult> {
  const voiceId = normalizeVoiceId(requestedVoiceId);
  const existingBuild = demoInFlightBuilds.get(voiceId);
  if (existingBuild) return existingBuild;

  const cachePath = path.resolve(NARRATOR_AUDIO_DIR, `demo_bundle_${voiceId}.json`);

  const taskPromise = (async (): Promise<DemoNarratorBundleResult> => {
    let cached: CachedDemoFilePayload | null = null;
    if (fs.existsSync(cachePath)) {
      try {
        cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as CachedDemoFilePayload;
      } catch {
        cached = null;
      }
    }

    const inputs: CategoryScriptInput[] = DEMO_CATEGORY_SEEDS.map((seed, idx) => ({
      galaName: DEMO_GALA_NAME,
      categoryId: seed.id,
      categoryName: seed.name,
      categoryDescription: seed.description,
      nominees: seed.nominees.map((n) => n.name),
      winners: seed.winners.map((w) => w.name),
      hasOfficialTie: seed.hasOfficialTie,
      isUnanimous: seed.isUnanimous,
      winnerReasons: seed.winnerReasons,
      canRevealWinners: true,
      categoryIndex: idx,
      totalCategories: DEMO_CATEGORY_SEEDS.length,
      nextCategoryName: DEMO_CATEGORY_SEEDS[idx + 1]?.name,
    }));

    // Fast path: if every demo category hash matches cache and every WAV file exists & is ready
    if (cached && cached.voiceId === voiceId && cached.scriptsByCatId) {
      const allReady = inputs.every((inp) => {
        const expectedHash = computeCategoryDataHash(inp);
        const s = cached?.scriptsByCatId?.[inp.categoryId];
        if (!s || cached?.scriptHashes?.[inp.categoryId] !== expectedHash) return false;
        return (
          s.clips.length > 0 &&
          s.clips.every((c) => c.status === 'ready' && isWavUrlValidOnDisk(c.audioUrl))
        );
      });
      if (allReady) {
        return {
          voiceId,
          scriptsByCatId: cached.scriptsByCatId,
          summary: summarizeDemoScripts(cached.scriptsByCatId),
        };
      }
    }

    const scriptsByCatId: Record<string, DemoNarratorScript> = {};
    const scriptHashes: Record<string, string> = {};

    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];
      const expectedHash = computeCategoryDataHash(input);
      scriptHashes[input.categoryId] = expectedHash;

      const prevScript = cached?.scriptsByCatId?.[input.categoryId];
      const prevHash = cached?.scriptHashes?.[input.categoryId];

      let generated: GeneratedCategoryScript;
      if (prevScript && prevHash === expectedHash) {
        generated = {
          introText: prevScript.introText,
          nomineesLeadText: prevScript.nomineesLeadText,
          nomineeLines: prevScript.nomineeLines,
          nomineesOutroText: prevScript.nomineesOutroText,
          suspenseText: prevScript.suspenseText,
          winnerText: prevScript.winnerText,
          reasonsText: prevScript.reasonsText,
          closingText: prevScript.closingText,
        };
      } else {
        generated = await generateCategoryScriptWithAI(input);
      }

      const specs = buildDemoClipSpecs(generated);
      const clips: DemoNarratorClip[] = [];

      for (const spec of specs) {
        const prevClip = prevScript?.clips.find(
          (c) =>
            c.clipKey === spec.clipKey &&
            c.text === spec.text &&
            c.voiceId === voiceId &&
            c.status === 'ready' &&
            isWavUrlValidOnDisk(c.audioUrl)
        );
        if (prevClip) {
          clips.push(prevClip);
          continue;
        }

        try {
          const synth = await synthesizeAndCacheWavClip({
            text: spec.text,
            voiceId,
            phase: spec.phase,
          });
          clips.push({
            clipKey: spec.clipKey,
            categoryId: input.categoryId,
            phase: spec.phase,
            nomineeIndex: spec.nomineeIndex,
            text: spec.text,
            voiceId,
            audioUrl: synth.audioUrl,
            status: 'ready',
          });
          await new Promise((r) => setTimeout(r, 120));
        } catch (err) {
          clips.push({
            clipKey: spec.clipKey,
            categoryId: input.categoryId,
            phase: spec.phase,
            nomineeIndex: spec.nomineeIndex,
            text: spec.text,
            voiceId,
            audioUrl: '',
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Error de síntesis TTS',
          });
        }
      }

      scriptsByCatId[input.categoryId] = {
        categoryId: input.categoryId,
        categoryName: input.categoryName,
        ...generated,
        manuallyEdited: false,
        isOutdated: false,
        resultsLocked: false,
        clips,
      };
    }

    const summary = summarizeDemoScripts(scriptsByCatId);
    // Persist cache atomically so subsequent opens load instantaneously
    try {
      const tmpPath = `${cachePath}.tmp`;
      const payload: CachedDemoFilePayload = {
        voiceId,
        scriptHashes,
        scriptsByCatId,
      };
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpPath, cachePath);
    } catch (err) {
      console.warn('Could not persist demo narrator bundle cache:', err);
    }

    return {
      voiceId,
      scriptsByCatId,
      summary,
    };
  })().finally(() => {
    demoInFlightBuilds.delete(voiceId);
  });

  demoInFlightBuilds.set(voiceId, taskPromise);
  return taskPromise;
}

export function warmDefaultDemoNarratorBundle(): void {
  if (!process.env.GEMINI_API_KEY?.trim()) return;
  const cachePath = path.resolve(NARRATOR_AUDIO_DIR, 'demo_bundle_male_charon.json');
  if (fs.existsSync(cachePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as CachedDemoFilePayload;
      const summary = summarizeDemoScripts(parsed.scriptsByCatId || {});
      if (summary.totalClips > 0 && summary.readyClips === summary.totalClips) {
        return;
      }
    } catch {
      // rebuild cleanly below
    }
  }
  setTimeout(() => {
    void getOrBuildDemoNarratorBundle('male_charon').catch((err) => {
      console.warn('Background demo narrator warm-up skipped:', err);
    });
  }, 1500);
}
