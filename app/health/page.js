import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { healthAccess } from '../../lib/health/storage.js';
import HealthDashboard from './HealthDashboard.js';

export const metadata = {
  title: 'Mayavi Health – Calorie Counter & Weight Tracker',
  robots: { index: false, follow: false },
  alternates: { canonical: '/health' },
};

export default async function HealthPage() {
  if (!await healthAccess({ headers: await headers(), url: 'https://tracker.mayavicargo.com/health' })) redirect('/');
  return <HealthDashboard />;
}
