import { BarChart2 } from "lucide-react";

export default function IconDashboard({
  color = "gray-700",
  size = "20",
}: {
  color?: string;
  size?: string;
}) {
  return (
    <BarChart2
      style={{ width: `${size}px`, height: `${size}px` }}
      className={`text-${color}`}
      strokeWidth={1.5}
    />
  );
}
