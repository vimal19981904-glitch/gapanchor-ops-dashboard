import { NextRequest, NextResponse } from 'next/server';
import { canAccessModule, getSessionUser } from '@/lib/auth/rbac';
import { getGeminiConfig } from '@/lib/gemini-client';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const FAST_TRANSCRIPTION_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-flash-lite-latest',
];

export async function POST(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  if (!canAccessModule(user, 'ai-agent')) {
    return NextResponse.json({ success: false, error: 'Forbidden: AI Agent access is restricted.' }, { status: 403 });
  }

  try {
    const { apiKey } = getGeminiConfig();
    if (!apiKey) {
      return NextResponse.json(
        { success: false, error: 'GEMINI_API_KEY is not configured for voice transcription.' },
        { status: 503 },
      );
    }

    const formData = await req.formData();
    const audioField = formData.get('audio');
    if (!audioField || !(audioField instanceof Blob)) {
      return NextResponse.json(
        { success: false, error: 'No audio recording found in request.' },
        { status: 400 },
      );
    }

    if (audioField.size < 256) {
      return NextResponse.json({ success: true, transcript: '' });
    }

    if (audioField.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Audio recording exceeds 5 MB limit.' },
        { status: 413 },
      );
    }

    const cleanMime = (audioField.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const base64Audio = Buffer.from(await audioField.arrayBuffer()).toString('base64');

    let lastErr = '';
    for (const model of FAST_TRANSCRIPTION_MODELS) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: 'Transcribe the exact spoken words in this CRM voice command. Preserve employee names like Employee A, Employee B, Employee C, Master Admin, dates/times, and lead names accurately. Output ONLY the plain spoken transcript. If there is only silence, output [SILENCE].',
                    },
                    {
                      inlineData: {
                        mimeType: cleanMime,
                        data: base64Audio,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0.0,
                maxOutputTokens: 256,
              },
            }),
          },
        );

        if (!res.ok) {
          lastErr = await res.text();
          continue;
        }

        const data = await res.json();
        const parts = data.candidates?.[0]?.content?.parts || [];
        const textPart = parts.find((p: any) => p.text && !p.thought);
        const rawText = String(textPart?.text || parts[0]?.text || '').trim();
        if (!rawText) continue;

        const cleaned = rawText
          .replace(/\[SILENCE\]/gi, '')
          .replace(/^["']|["']$/g, '')
          .trim();

        return NextResponse.json({
          success: true,
          transcript: cleaned,
          model,
        });
      } catch (err: any) {
        lastErr = err?.name === 'AbortError' ? 'Voice transcription timed out' : String(err?.message || err);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    return NextResponse.json(
      { success: false, error: lastErr || 'Could not transcribe voice input.' },
      { status: 502 },
    );
  } catch (err: any) {
    console.error('[POST /api/ai-agent/transcribe]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Voice transcription error' },
      { status: 500 },
    );
  }
}
