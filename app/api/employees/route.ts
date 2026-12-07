import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const employees = await prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        assignedCourse: true,
      },
      orderBy: [{ role: 'desc' }, { name: 'asc' }],
    });
    return NextResponse.json({ success: true, employees });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to load employees' },
      { status: 500 },
    );
  }
}
