"use client";
import { Toaster } from "sileo";

export function SileoToaster() {
  return (
    <Toaster
      position="bottom-right"
      theme="light"
      offset={{ bottom: 20, right: 20 }}
      options={{
        fill: "#1f1c27",
        roundness: 14,
        autopilot: { expand: 150, collapse: 3500 },
        styles: {
          title: "normal-case! font-semibold tracking-normal",
          description: "text-[13px]! leading-5! text-[#d6d0e2]!",
        },
      }}
    />
  );
}
