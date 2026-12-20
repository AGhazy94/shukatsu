/** A thin share bar in the seal: how much of something needed the user. The label carries the number for screen readers. */
export function Meter({ share, label }: { share: number; label: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, share)) * 100);
  return (
    <span role="img" aria-label={label} className="bg-border relative inline-block h-0.5 w-28 shrink-0 align-middle">
      <span className="bg-seal absolute inset-y-0 left-0" style={{ width: `${percent}%` }} />
    </span>
  );
}
