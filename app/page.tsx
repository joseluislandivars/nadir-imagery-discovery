"use client";

import dynamic from "next/dynamic";

const DiscoverApp = dynamic(() => import("@/components/discover-app").then((mod) => mod.DiscoverApp), {
  ssr: false,
});

export default function Page() {
  return <DiscoverApp />;
}
