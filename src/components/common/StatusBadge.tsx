import React from 'react';
import { CheckCircle2, Clock, AlertTriangle, ShieldCheck } from 'lucide-react';

export type StatusType = 'verified' | 'pending' | 'new' | 'flagged';

interface Props {
  status: StatusType;
}

export const StatusBadge: React.FC<Props> = ({ status }) => {
  const configs = {
    verified: {
      label: 'VERIFIED',
      bg: 'bg-live/10 text-live border-live/20',
      icon: <ShieldCheck className="h-3 w-3" />,
    },
    pending: {
      label: 'PENDING',
      bg: 'bg-gold/15 text-gold-deep border-gold/30',
      icon: <Clock className="h-3 w-3" />,
    },
    new: {
      label: 'NEW',
      bg: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
      icon: <CheckCircle2 className="h-3 w-3" />,
    },
    flagged: {
      label: 'FLAGGED',
      bg: 'bg-warn/10 text-warn border-warn/20',
      icon: <AlertTriangle className="h-3 w-3" />,
    },
  };

  const config = configs[status] || configs.verified;

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wider ${config.bg}`}>
      {config.icon}
      {config.label}
    </span>
  );
};
