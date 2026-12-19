import { QRCodeSVG } from 'qrcode.react';

export const QR_TARGETS = [
  { path: '/phone/agent/AG-007', caption: "Jouez l'agent de terrain", sub: 'Terminal AG-007 · Masina' },
  { path: '/phone/customer/cust-jonathan', caption: 'Jouez Jonathan', sub: 'Compte prêté · e-mail' },
];

export default function QrPanel({ baseUrl, size = 140 }: { baseUrl: string; size?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {QR_TARGETS.map((c) => {
        const url = `${baseUrl}${c.path}`;
        return (
          <a key={c.path} href={url} target="_blank" rel="noreferrer" className="flex flex-col items-center rounded-xl border border-slate-800 bg-slate-900 p-3 hover:border-slate-600">
            <div className="rounded-lg bg-white p-2">
              <QRCodeSVG value={url} size={size} />
            </div>
            <div className="mt-2 text-center font-semibold text-slate-50">{c.caption}</div>
            <div className="text-center text-xs text-slate-400">{c.sub}</div>
          </a>
        );
      })}
    </div>
  );
}
