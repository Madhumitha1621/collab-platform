import { timeAgo } from '../format';

export function TimeAgo({ iso, prefix = '' }: { iso: string; prefix?: string }) {
  return (
    <time className="muted small" dateTime={iso} title={new Date(iso).toLocaleString()}>
      {prefix}
      {timeAgo(iso)}
    </time>
  );
}
