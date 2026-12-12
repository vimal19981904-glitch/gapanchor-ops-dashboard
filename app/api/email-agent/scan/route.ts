import { NextResponse } from 'next/server';
import { rejectIfDemo } from '@/lib/wacrm/api-auth';
import { requireEmailAgentAdmin } from '@/lib/email-agent/auth';
import { runEmailIntelligenceScan } from '@/lib/email-agent/task-intelligence';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isAuthorizedWorkerCron(req: Request): boolean {
  const secret = process.env.WORKER_SECRET || process.env.CRON_SECRET || '';
  if (!secret) return false;
  const headerSecret = req.headers.get('x-worker-secret') || '';
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  return headerSecret === secret || bearer === secret;
}

export async function POST(req: Request) {
  const isCron = isAuthorizedWorkerCron(req);
  let triggeredBy = 'Cron Scheduler';

  if (!isCron) {
    const gate = requireEmailAgentAdmin(req);
    if (gate.errorResponse) return gate.errorResponse;
    const demoBlocked = rejectIfDemo(gate.user, 'scanning Outlook mailbox');
    if (demoBlocked) return demoBlocked;
    triggeredBy = gate.user.name || gate.user.email;
  }

  try {
    const result = await runEmailIntelligenceScan({
      trigger: isCron ? 'CRON' : 'MANUAL',
      triggeredBy,
    });
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  } catch (err: any) {
    console.error('[API /api/email-agent/scan POST]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Scan failed' },
      { status: 500 },
    );
  }
}
