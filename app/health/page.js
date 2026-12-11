import HealthDashboard from './HealthDashboard.js';

export const metadata = {
  title: 'Mayavi Health – Calorie Counter & Weight Tracker',
  robots: { index: false, follow: false },
  alternates: { canonical: '/health' },
};

export default function HealthPage() {
  return <HealthDashboard />;
}
