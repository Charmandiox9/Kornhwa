import type { HTMLAttributes } from "react";

type BadgeVariant = "default" | "success" | "warning" | "danger";
export function Badge({
  variant = "default",
  className = "",
  ...props
}: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return (
    <span
      className={`ui-badge ui-badge--${variant} ${className}`.trim()}
      {...props}
    />
  );
}
