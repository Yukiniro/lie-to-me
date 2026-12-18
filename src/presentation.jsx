export const stamp = (ms) =>
  [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const formatDate = (id) => new Date(Number(id)).toLocaleString("zh-CN", { hour12: false });
export function Icon({ label, icon: Shape, action, kind = "regular" }) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={action}>
      <Shape weight={kind} />
    </button>
  );
}
