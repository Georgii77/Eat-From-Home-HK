import type { LogEntry } from './types';

type Props = {
  logs: LogEntry[];
  onClear: () => void;
};

export default function CommandConsole({ logs, onClear }: Props) {
  return (
    <section style={{ marginTop: 24 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <h3 style={{ margin: 0 }}>Command / Error Console</h3>

        <button onClick={onClear} disabled={logs.length === 0}>
          Clear
        </button>
      </div>

      <pre
        style={{
          background: '#111',
          color: '#f5f5f5',
          padding: 14,
          borderRadius: 8,
          minHeight: 150,
          maxHeight: 260,
          overflowY: 'auto',
          whiteSpace: 'pre-wrap',
          marginTop: 10,
        }}
      >
        {logs.length === 0
          ? 'No commands yet.'
          : logs
              .map(
                (log) =>
                  `[${log.time}] ${log.kind.toUpperCase()} - ${log.text}`,
              )
              .join('\n')}
      </pre>
    </section>
  );
}
