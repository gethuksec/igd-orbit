import type { LucideIcon } from 'lucide-react';
import { LineChart, Line, ResponsiveContainer } from 'recharts';
import { KPICardSkeleton } from './LoadingSkeleton';

interface KPICardProps {
  title: string;
  value: string | number;
  change?: string;
  changeType?: 'positive' | 'negative' | 'neutral';
  sparklineData?: Array<{ date: string; value: number }>;
  icon?: LucideIcon;
  iconColor?: string;
  gradient?: string;
  textColor?: string;
  border?: string;
  isLoading?: boolean;
}

export function KPICard({
  title,
  value,
  change,
  changeType = 'neutral',
  sparklineData,
  icon: Icon,
  iconColor = 'text-indonesia-red-600 dark:text-indonesia-red-400',
  gradient,
  textColor,
  border,
  isLoading = false,
}: KPICardProps) {
  if (isLoading) {
    return <KPICardSkeleton />;
  }

  const changeColor =
    changeType === 'positive'
      ? 'text-success-600 dark:text-emerald-400'
      : changeType === 'negative'
        ? 'text-danger-600 dark:text-red-400'
        : 'text-gray-600 dark:text-gray-400';

  return (
    <div
      className={`bg-white dark:bg-gray-900 rounded-lg shadow-md p-4 sm:p-5 min-w-0 ${border || ''} ${
        gradient ? `bg-gradient-to-br ${gradient} text-white` : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-3 sm:mb-4 min-w-0">
        <h3 className={`text-sm font-medium truncate ${textColor || 'text-gray-600 dark:text-gray-400'}`}>{title}</h3>
        {Icon && (
          <div className={`p-2 rounded-lg ${gradient ? 'bg-white/20' : 'bg-indonesia-red-50 dark:bg-indonesia-red-950'}`}>
            <Icon className={`w-5 h-5 ${iconColor}`} />
          </div>
        )}
      </div>
      <p className={`text-2xl sm:text-3xl font-bold mb-2 break-words ${textColor || 'text-gray-900 dark:text-gray-100'}`}>{value}</p>
      {change && (
        <div className="flex items-center gap-2">
          <span className={`text-sm font-medium ${changeColor}`}>{change}</span>
          {sparklineData && sparklineData.length > 0 && (
            <div className="ml-auto w-20 h-8">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={sparklineData}>
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={changeType === 'positive' ? '#10b981' : '#ef4444'}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

