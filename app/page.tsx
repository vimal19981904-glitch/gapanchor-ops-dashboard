import React from 'react';
import DashboardClient from '@/components/DashboardClient';
import { getSessionUser } from '@/lib/auth/rbac';
import { getDashboardBootstrapData } from '@/lib/dashboard/bootstrap';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const sessionUser = getSessionUser();
  const initialData = await getDashboardBootstrapData(sessionUser);

  return <DashboardClient initialData={initialData} initialUser={sessionUser} />;
}
