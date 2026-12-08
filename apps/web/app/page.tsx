import type { HealthStatus } from '@vanguard/shared';

async function getApiHealth(): Promise<HealthStatus | null> {
  try {
    const res = await fetch(`${process.env.API_URL ?? 'http://localhost:3001/api'}/health`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as HealthStatus;
  } catch {
    return null;
  }
}

export default async function HomePage() {
  const health = await getApiHealth();

  return (
    <main>
      <h1>Vanguard ERP</h1>
      <p>Print shop &amp; accounting — scaffold</p>
      <p data-testid="api-health">
        API health: {health ? JSON.stringify(health) : 'unreachable'}
      </p>
    </main>
  );
}
