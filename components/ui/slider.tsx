"use client";

import * as SliderPrimitive from "@radix-ui/react-slider";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export function Slider({
  className,
  compact = false,
  thumbLabel = "Value",
  ...props
}: ComponentProps<typeof SliderPrimitive.Root> & { compact?: boolean; thumbLabel?: string }) {
  return (
    <SliderPrimitive.Root className={cn("relative flex touch-none items-center", compact ? "h-3.5 min-w-0 flex-1" : "h-5 w-full", className)} {...props}>
      <SliderPrimitive.Track className={cn("relative grow rounded-full bg-black/10", compact ? "h-0.5" : "h-1")}>
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-blue" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className={cn("block rounded-full border border-black/10 bg-white shadow", compact ? "h-2.5 w-2.5" : "h-4 w-4")} aria-label={thumbLabel} />
    </SliderPrimitive.Root>
  );
}
