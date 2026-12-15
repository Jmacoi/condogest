import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/format";

const badgeVariants = cva("neu-badge", {
  variants: {
    variant: {
      default: "",
      success: "neu-badge--success",
      warning: "neu-badge--warning",
      danger: "neu-badge--danger",
      info: "neu-badge--info",
      outline: "border border-[var(--border-interactive)] bg-transparent text-[var(--neu-text-secondary)]",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
