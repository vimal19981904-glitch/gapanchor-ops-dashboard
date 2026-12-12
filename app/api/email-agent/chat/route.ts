import { NextResponse } from 'next/server';
import { requireEmailAgentUser } from '@/lib/email-agent/auth';
import { runEmailIntelligenceChat } from '@/lib/email-agent/chat-engine';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: Request) {
  const gate = requireEmailAgentUser(req);
  if (gate.errorResponse) return gate.errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const question = String(body?.question || '').trim();
    if (!question) {
      return NextResponse.json({ success: false, error: 'Question is required' }, { status: 400 });
    }

    const result = await runEmailIntelligenceChat({
      question,
      user: gate.user,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[API /api/email-agent/chat POST]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to query Email Intelligence' },
      { status: 500 },
    );
  }
}
