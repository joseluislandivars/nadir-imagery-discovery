"use client";

import * as SliderPrimitive from "@radix-ui/react-slider";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export function Slider({
  className,
  thumbLabel = "Value",
  ...props
}: ComponentProps<typeof SliderPrimitive.Root> & { thumbLabel?: string }) {
  return (
    <SliderPrimitive.Root className={cn("relative flex h-5 w-full touch-none items-center", className)} {...props}>
      <SliderPrimitive.Track className="relative h-1 grow rounded-full bg-black/10">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-blue" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="block h-4 w-4 rounded-full border border-black/10 bg-white shadow" aria-label={thumbLabel} />
    </SliderPrimitive.Root>
  );
}
