interface StatusBadgeProps {
  value: string;
}

export function humanizeStatus(value: string): string {
  const phrase = value.split("_").filter(Boolean).join(" ").toLowerCase();
  return phrase ? `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}` : "Unknown";
}

export function StatusBadge({ value }: StatusBadgeProps) {
  const normalized = value.toLowerCase();
  return (
    <span className={`status-badge status-${normalized}`}>
      <span className="status-dot" aria-hidden="true" />
      {humanizeStatus(value)}
    </span>
  );
}
