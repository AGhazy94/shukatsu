import { type LinkProps, Link as RouterLink } from "react-router";
import { cn } from "@/utils/cn";

export function Link({ className, ...props }: LinkProps) {
  return (
    <RouterLink
      className={cn(
        "text-primary focus-visible:outline-ring rounded-control font-medium underline decoration-1 underline-offset-[0.2em] hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2",
        className,
      )}
      {...props}
    />
  );
}
