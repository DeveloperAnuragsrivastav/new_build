import React from 'react';
import { Database, Calendar, Mail, Layers, TrendingUp, TrendingDown } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export const MetricStrip: React.FC = () => {
  const stats = useAppStore((state) => state.warehouse.stats);

  const metrics = [
    {
      id: 'total',
      label: 'COLLECTED LEADS',
      value: stats.totalLeads.toLocaleString(),
      icon: Database,
      trend: '+12.4%',
      isPositive: true,
    },
    {
      id: 'today',
      label: 'ADDED TODAY',
      value: stats.newToday.toLocaleString(),
      icon: Calendar,
      trend: '+8 today',
      isPositive: true,
    },
    {
      id: 'email',
      label: 'VERIFIED EMAILS',
      value: `${stats.emailPercentage}%`,
      icon: Mail,
      trend: '+3.1%',
      isPositive: true,
    },
    {
      id: 'industries',
      label: 'INDUSTRIES',
      value: stats.industriesCovered.toString(),
      icon: Layers,
      trend: stats.industriesCovered > 0 ? 'Active' : 'Empty',
      isPositive: true,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {metrics.map((m) => {
        const Icon = m.icon;
        return (
          <div
            key={m.id}
            className="flex flex-col justify-between rounded-xl border border-border bg-white p-4 shadow-sm transition-all hover:shadow-md hover:border-gold/50"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-navy-dim">
                {m.label}
              </span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cream text-navy">
                <Icon className="h-4 w-4 text-navy-dim" />
              </div>
            </div>

            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-extrabold tracking-tight text-navy">
                {m.value}
              </span>

              <span
                className={`inline-flex items-center gap-1 font-mono text-xs font-semibold ${
                  m.isPositive ? 'text-live' : 'text-warn'
                }`}
              >
                {m.isPositive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                {m.trend}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
