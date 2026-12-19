import type { Icon as PhosphorIcon, IconWeight } from "@phosphor-icons/react";

export const stamp = (ms: number) =>
  [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const formatDate = (id: string) =>
  new Date(Number(id)).toLocaleString("zh-CN", { hour12: false });
export function Icon({
  label,
  icon: Shape,
  action,
  kind = "regular",
}: {
  label: string;
  icon: PhosphorIcon;
  action: () => void;
  kind?: IconWeight;
}) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={action}>
      <Shape weight={kind} />
    </button>
  );
}
