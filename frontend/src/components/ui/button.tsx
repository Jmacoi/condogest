import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/format";

const buttonVariants = cva("neu-button text-sm", {
  variants: {
    variant: {
      default: "",
      primary: "neu-button--primary",
      destructive: "neu-button--danger",
      outline: "",
      secondary: "neu-button--sunken",
      ghost: "neu-button--ghost",
    },
    size: {
      default: "",
      sm: "min-h-10 px-3 py-1.5 text-xs",
      lg: "min-h-12 px-6 text-base",
      icon: "min-h-0 h-11 w-11 p-0",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, isLoading = false, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {isLoading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  )
);
Button.displayName = "Button";
