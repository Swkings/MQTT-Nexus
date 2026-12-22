import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, LineChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { X } from 'lucide-react';
import type { MqttMessage } from '../hooks/useMqtt';
import { formatTime, parsePayload, readField, type Field } from '../lib/messages';

interface ChartPanelProps {
  messages: MqttMessage[];
  charts: Field[];
  toggleChart: (field: Field) => void;
  onClose: () => void;
}

interface Sample {
  timestamp: number;
  value: string | number | boolean;
}

function Series({ data, now }: { data: Sample[]; now: number }) {
  const { categories, points } = useMemo(() => {
    const numeric = data.every(sample => typeof sample.value === 'number');
    const categories = numeric ? [] : Array.from(new Set(data.map(sample => String(sample.value)))).sort();
    const indexes = new Map(categories.map((name, index) => [name, index]));
    const points = numeric ? data : data.map(sample => ({ ...sample, value: indexes.get(String(sample.value))! }));
    return { categories, points };
  }, [data]);

  if (!data.length) {
    return <div className="flex h-full items-center justify-center text-xs text-(--text-secondary)">No values in recent messages</div>;
  }

  const start = data[0].timestamp;
  const end = Math.max(start + 1, now, data[data.length - 1].timestamp);
  const categorical = categories.length > 0;
  return (
    <ResponsiveContainer width="100%" height={144} minWidth={0}>
      <LineChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-primary)" vertical={false} />
        <XAxis
          dataKey="timestamp"
          type="number"
          domain={[start, end]}
          stroke="var(--text-secondary)"
          fontSize={10}
          minTickGap={22}
          tickFormatter={timestamp => formatTime(timestamp).slice(11, end - start < 5000 ? 23 : 19)}
        />
        <YAxis
          stroke="var(--text-secondary)"
          fontSize={10}
          width={categorical ? 70 : 54}
          domain={categorical ? [-0.5, categories.length - 0.5] : ['auto', 'auto']}
          ticks={categorical ? categories.map((_, i) => i) : undefined}
          tickFormatter={value => {
            if (!categorical) return value.toLocaleString();
            const label = categories[value] ?? '';
            return label.length > 10 ? label.slice(0, 9) + '…' : label;
          }}
        />
        <Tooltip
          isAnimationActive={false}
          contentStyle={{ background: 'var(--bg-primary)', borderColor: 'var(--border-primary)', borderRadius: 6, fontSize: 12 }}
          labelFormatter={timestamp => formatTime(Number(timestamp))}
          formatter={value => [categorical ? categories[Number(value)] : value, 'Value']}
        />
        <Line
          type={categorical ? 'stepAfter' : 'linear'}
          dataKey="value"
          stroke="var(--accent)"
          strokeWidth={1.75}
          dot={data.length < 100 ? { r: 2, fill: 'var(--bg-primary)' } : false}
          activeDot={{ r: 4 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function ChartPanel({ messages, charts, toggleChart, onClose }: ChartPanelProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const series = useMemo(() => {
    const samples = charts.map((): Sample[] => []);
    // Newest first in the message buffer. Reverse once to keep equal timestamps in arrival order.
    for (let i = messages.length - 1; i >= 0; i--) {
      const { timestamp, payload } = messages[i];
      const { value } = parsePayload(payload);
      charts.forEach((field, index) => {
        const sample = readField(value, field.keys);
        if (typeof sample === 'string' || typeof sample === 'boolean' || typeof sample === 'number') {
          samples[index].push({ timestamp, value: sample });
        }
      });
    }
    return samples;
  }, [messages, charts]);

  return (
    <section className="custom-scrollbar h-full overflow-y-auto">
      {charts.length > 1 && (
        <div className="flex items-center justify-between border-b px-3 py-2 text-xs font-medium">
          Monitoring {charts.length} fields
          <button type="button" className="text-(--accent)" onClick={onClose}>Close all</button>
        </div>
      )}
      {charts.map((field, index) => (
        <div key={field.path} className="border-b last:border-b-0">
          <div className="flex items-center gap-2 px-3 py-1">
            <h3 className="min-w-0 flex-1 truncate font-mono text-xs text-(--accent)" title={field.path}>{field.path}</h3>
            <span className="nx-count">{series[index].length}</span>
            <button type="button" className="nx-icon" title={`Stop monitoring ${field.path}`} onClick={() => toggleChart(field)}>
              <X size={15} />
            </button>
          </div>
          <div className="h-36 min-w-0">
            <Series data={series[index]} now={now} />
          </div>
        </div>
      ))}
    </section>
  );
}
