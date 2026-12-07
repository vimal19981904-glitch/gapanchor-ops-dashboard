import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rejectIfDemo, requireModuleAccess } from '@/lib/wacrm/api-auth';

export const dynamic = 'force-dynamic';

const SERVICE_KEY = 'pipeline_state';

interface PipelineStatePayload {
  removedIds: string[];
  pushedIds: string[];
  pushedTimestamps: Record<string, string>;
}

function parseState(raw: string | null | undefined): PipelineStatePayload {
  if (!raw) {
    return { removedIds: [], pushedIds: [], pushedTimestamps: {} };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PipelineStatePayload>;
    return {
      removedIds: Array.isArray(parsed.removedIds) ? parsed.removedIds.filter(Boolean) : [],
      pushedIds: Array.isArray(parsed.pushedIds) ? parsed.pushedIds.filter(Boolean) : [],
      pushedTimestamps:
        parsed.pushedTimestamps && typeof parsed.pushedTimestamps === 'object'
          ? parsed.pushedTimestamps
          : {},
    };
  } catch {
    return { removedIds: [], pushedIds: [], pushedTimestamps: {} };
  }
}

export async function GET(req: Request) {
  const auth = requireModuleAccess('enquiries', req);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const row = await prisma.integrationConfig.findUnique({
      where: { service: SERVICE_KEY },
      select: { metadata: true, updatedAt: true },
    });

    const state = parseState(row?.metadata);
    return NextResponse.json({
      success: true,
      ...state,
      updatedAt: row?.updatedAt ?? null,
    });
  } catch (err) {
    console.error('[GET /api/pipeline-state]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load pipeline state' },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const auth = requireModuleAccess('enquiries', req);
  if (auth.errorResponse) return auth.errorResponse;

  const demoGuard = rejectIfDemo(auth.user, 'pipeline modifications');
  if (demoGuard) return demoGuard;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'add' | 'remove' | 'reset';
      leadIds?: string[];
      pushedTimestamps?: Record<string, string>;
    };

    const action = body.action;
    const ids = Array.isArray(body.leadIds)
      ? body.leadIds.map((id) => String(id).trim()).filter(Boolean)
      : [];

    const existingRow = await prisma.integrationConfig.findUnique({
      where: { service: SERVICE_KEY },
      select: { metadata: true },
    });
    const current = parseState(existingRow?.metadata);

    let nextState: PipelineStatePayload = { ...current };

    if (action === 'reset') {
      nextState = {
        removedIds: [],
        pushedIds: [],
        pushedTimestamps: current.pushedTimestamps,
      };
    } else if (action === 'remove') {
      const removeSet = new Set([...current.removedIds, ...ids]);
      const idSet = new Set(ids);
      nextState = {
        removedIds: Array.from(removeSet),
        pushedIds: current.pushedIds.filter((id) => !idSet.has(id)),
        pushedTimestamps: current.pushedTimestamps,
      };
    } else if (action === 'add') {
      const idSet = new Set(ids);
      const nowIso = new Date().toISOString();
      const mergedTimestamps = {
        ...current.pushedTimestamps,
        ...(body.pushedTimestamps || {}),
      };
      for (const id of ids) {
        if (!mergedTimestamps[id]) mergedTimestamps[id] = nowIso;
      }
      nextState = {
        removedIds: current.removedIds.filter((id) => !idSet.has(id)),
        pushedIds: Array.from(new Set([...ids, ...current.pushedIds])),
        pushedTimestamps: mergedTimestamps,
      };
    } else {
      return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
    }

    await prisma.integrationConfig.upsert({
      where: { service: SERVICE_KEY },
      update: {
        connected: true,
        metadata: JSON.stringify(nextState),
        lastSynced: new Date(),
      },
      create: {
        service: SERVICE_KEY,
        connected: true,
        metadata: JSON.stringify(nextState),
        lastSynced: new Date(),
      },
    });

    return NextResponse.json({ success: true, ...nextState });
  } catch (err) {
    console.error('[POST /api/pipeline-state]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to persist pipeline state' },
      { status: 500 },
    );
  }
}
