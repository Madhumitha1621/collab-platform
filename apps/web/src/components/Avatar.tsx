/** One colour per person, used for their cursor and avatar everywhere. All pass AA contrast with white text. */
const PERSON_COLORS = ['#b4380b', '#23752f', '#1661a8', '#8a2ba6', '#b01f52', '#0a6e7d', '#8f5200', '#5336b5'];

export function colorFor(userId: string): string {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return PERSON_COLORS[Math.abs(hash) % PERSON_COLORS.length];
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 1)).toUpperCase();
}

/** Decorative: the person's name must be available next to it or in the surrounding label. */
export function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <span className="avatar" style={{ background: color }} title={name} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
