import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The type scale's own names (tokens.css --text-*), so a size is never dropped as if it were a colour.
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["label", "control", "h2", "title"] } } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
