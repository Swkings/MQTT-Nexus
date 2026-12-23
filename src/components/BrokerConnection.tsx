import { CircleAlert, LoaderCircle, Power, PowerOff } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import { cn } from '../lib/utils';

const states = {
  connected: { label: 'Connected', action: 'Disconnect', Icon: Power },
  connecting: { label: 'Connecting…', action: 'Cancel connection', Icon: LoaderCircle },
  disconnected: { label: 'Disconnected', action: 'Reconnect', Icon: PowerOff },
  error: { label: 'Connection failed', action: 'Reconnect', Icon: CircleAlert },
};

interface BrokerConnectionProps {
  session: Pick<BrokerSession, 'active' | 'status' | 'select'>;
  compact?: boolean;
}

export function BrokerConnection({ session, compact }: BrokerConnectionProps) {
  const { active, status, select } = session;
  if (!active) return null;
  const { label, action, Icon } = states[status];
  const description = `${active.name} · ${label}`;

  return (
    <div data-connection={compact ? status : undefined}
      className={cn('flex items-center', compact ? 'min-w-0 gap-2 rounded-lg sm:ml-2 min-[760px]:border min-[760px]:pr-2.5' : 'ml-2 mr-0.5')}>
      <span role="status" aria-atomic="true" className="sr-only">{description}</span>
      <button type="button" onClick={() => select(active)} aria-label={action} title={`${description} · ${action}`}
        className={cn('nx-icon text-(--connection) hover:bg-(--connection)/15 hover:text-(--connection)',
          !compact && 'bg-(--bg-primary)')}>
        <Icon size={17} className={cn(status === 'connecting' && 'motion-safe:animate-spin')} />
      </button>
      {compact && (
        <span className="hidden max-w-[20vw] truncate text-xs font-semibold min-[760px]:block" title={description}>
          {active.name}
        </span>
      )}
    </div>
  );
}
