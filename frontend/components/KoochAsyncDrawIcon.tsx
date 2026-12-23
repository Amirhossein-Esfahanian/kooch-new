"use client";

import { useEffect, useState } from "react";
import { KoochSvgIcon } from "./KoochSvgIcon";
import type { KoochDrawIcon } from "./KoochDrawIcon";

type DrawRenderer = typeof KoochDrawIcon;
type Props = Parameters<DrawRenderer>[0];

// One module request for all opt-in instances, including concurrent mounts.
// Cache rejection too: hover/rerenders must not repeatedly request a failed chunk.
let rendererPromise: Promise<DrawRenderer> | undefined;
function loadRenderer() {
  return rendererPromise ??= import("./KoochDrawIcon").then(module => module.KoochDrawIcon);
}

export function KoochAsyncDrawIcon({ animationDuration, ...props }: Props) {
  const [Renderer, setRenderer] = useState<DrawRenderer | null>(null);
  useEffect(() => {
    let active = true;
    void loadRenderer().then(renderer => {
      if (active) setRenderer(() => renderer);
    }, () => { /* Keep the original static icon if the chunk is unavailable. */ });
    return () => { active = false; };
  }, []);

  // SSR and the first hydration render are identical; no server-side import.
  return Renderer
    ? <Renderer {...props} animationDuration={animationDuration} />
    : <KoochSvgIcon {...props} style={{ verticalAlign: "middle", ...props.style }} />;
}
