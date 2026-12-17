import { Badge } from "@/components/ui/badge";

export function JointBadge({
  className,
  label = "Joint",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <Badge tone="joint" showDot className={className}>
      {label}
    </Badge>
  );
}
