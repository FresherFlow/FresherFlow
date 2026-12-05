// Local demo fixture for FF_DEMO_WALKINS=true (never set in production).
// Vendored here: the original repo-root fixtures/walkins.demo.js was never
// committed, which broke every from-scratch build of this worker.
export const DEMO_WALKINS: readonly Record<string, unknown>[] = [
  {
    id: 'demo-walkin-1',
    title: 'Software Engineer Walk-in Interview',
    company: 'DemoCorp',
    city: 'Hyderabad',
    venue: 'Demo Office, HITEC City',
    date: '2026-12-20',
    skills: ['JavaScript', 'React'],
  },
  {
    id: 'demo-walkin-2',
    title: 'Support Engineer Walk-in Drive',
    company: 'ExampleWorks',
    city: 'Bengaluru',
    venue: 'Demo Campus, Whitefield',
    date: '2026-12-22',
    skills: ['Communication', 'Troubleshooting'],
  },
];
