import { readFileSync } from 'node:fs';
import { enableFirebaseTelemetry } from '@genkit-ai/firebase';
import { googleAI } from '@genkit-ai/google-genai';
import { genkit, z } from 'genkit';
import { isSignedIn, onCallGenkit } from 'firebase-functions/https';
import { defineSecret } from 'firebase-functions/params';

const googleGenAiApiKey = defineSecret('GOOGLE_GENAI_API_KEY');

function loadLocalGoogleGenAiApiKey() {
  if (process.env.GOOGLE_GENAI_API_KEY) return;

  let envContents;
  try {
    envContents = readFileSync(new URL('../backend/.env', import.meta.url), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  const keyLine = envContents
    .split(/\r?\n/)
    .find((line) => /^\s*GOOGLE_GENAI_API_KEY\s*=/.test(line));
  if (!keyLine) return;

  const value = keyLine.replace(/^\s*GOOGLE_GENAI_API_KEY\s*=\s*/, '').trim();
  const unquotedValue = value.match(/^(['"])(.*)\1$/)?.[2] ?? value;
  if (unquotedValue) {
    process.env.GOOGLE_GENAI_API_KEY = unquotedValue;
  }
}

loadLocalGoogleGenAiApiKey();
enableFirebaseTelemetry();

const ai = genkit({
  plugins: [googleAI()],
  model: googleAI.model('gemini-2.5-flash'),
});

const askGioAiFlow = ai.defineFlow(
  {
    name: 'askGioAi',
    inputSchema: z.object({
      question: z.string().trim().min(1).max(4000),
      context: z.string().max(8000).default(''),
      language: z.string().trim().min(2).max(40).default('en'),
    }),
    outputSchema: z.object({
      answer: z.string(),
      model: z.string(),
      success: z.boolean(),
    }),
  },
  async ({ question, context, language }) => {
    const prompt = context
      ? `Context:\n${context}\n\nQuestion:\n${question}`
      : question;
    const { text } = await ai.generate({
      system: `You are GioAI, a concise and accurate assistant. Answer directly in ${language}. Keep answers to one or two sentences unless the question requires more detail.`,
      prompt,
      config: { temperature: 0.3 },
    });

    const answer = text.trim();
    if (!answer) {
      throw new Error('The model returned an empty answer.');
    }

    return {
      answer,
      model: 'Gemini 2.5 Flash',
      success: true,
    };
  }
);

export const askGioAi = onCallGenkit(
  {
    secrets: [googleGenAiApiKey],
    authPolicy: isSignedIn(),
    maxInstances: 5,
  },
  askGioAiFlow
);
