import React, { Suspense } from 'react';
import DashboardClient from '@/components/DashboardClient';
import DashboardLoading from './loading';
import { getSessionUser } from '@/lib/auth/rbac';
import { getDashboardBootstrapData } from '@/lib/dashboard/bootstrap';

export const dynamic = 'force-dynamic';

async function DashboardContent() {
  const sessionUser = getSessionUser();
  const initialData = await getDashboardBootstrapData(sessionUser);

  return <DashboardClient initialData={initialData} initialUser={sessionUser} />;
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardContent />
    </Suspense>
  );
}
