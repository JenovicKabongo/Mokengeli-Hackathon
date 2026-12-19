/** Phones shown during the demo. Each one has its own page: /phone/:kind/:id */
export const PHONES = [
  { kind: 'agent', id: 'AG-007', icon: '🏪', name: 'Agent Masina · AG-007', role: 'Agent de terrain', channel: 'SMS' },
  { kind: 'customer', id: 'victim-papy', icon: '👤', name: 'Papy M.', role: 'Victime', channel: 'SMS' },
  { kind: 'customer', id: 'cust-jonathan', icon: '👤', name: 'Jonathan B.', role: 'Compte prêté', channel: 'E-mail' },
] as const;

export const phonePath = (p: { kind: string; id: string }) => `/phone/${p.kind}/${p.id}`;
