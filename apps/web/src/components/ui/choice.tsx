import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/utils/cn";

type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: ReactNode;
  type?: "radio" | "checkbox";
};

/** A radio or checkbox on one 44px row: the box stays put and only its mark draws in. */
export function Choice({ label, type = "radio", className, ...props }: ChoiceProps) {
  return (
    <label
      className={cn(
        "min-h-control group flex cursor-pointer items-center gap-3 has-disabled:cursor-not-allowed",
        className,
      )}
    >
      <input
        type={type}
        className={cn(
          "border-rule-strong bg-card checked:border-foreground grid size-4.5 shrink-0 cursor-pointer appearance-none place-content-center border disabled:cursor-not-allowed disabled:opacity-60",
          "before:bg-foreground before:duration-fast before:ease-standard before:scale-80 before:opacity-0 before:transition-[opacity,scale] before:content-[''] checked:before:scale-100 checked:before:opacity-100",
          type === "radio"
            ? "rounded-full before:size-2 before:rounded-full"
            : "rounded-control before:size-2.75 before:[clip-path:polygon(14%_44%,0_59%,40%_100%,100%_20%,86%_6%,40%_70%)]",
        )}
        {...props}
      />
      <span className="group-has-disabled:text-muted-foreground group-has-checked:font-semibold">{label}</span>
    </label>
  );
}
