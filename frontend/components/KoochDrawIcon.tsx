"use client";

import { useId, type CSSProperties } from "react";
import { KoochSvgIcon, koochIconDimensions, type KoochSvgIconProps } from "./KoochSvgIcon";
import { iconDrawDefinitions } from "./icon-draw-definitions";
import sizing from "./KoochSvgIcon.module.css";
import styles from "./KoochDrawIcon.module.css";

type Props = KoochSvgIconProps & { animationDuration: number };

export function KoochDrawIcon({ src, size = "sm", mirrorInRtl = false, animationDuration,
  className = "", style, "aria-label": label, "aria-labelledby": labelledBy,
  "aria-hidden": ariaHidden, role, ...props }: Props) {
  const maskId = `kooch-draw-${useId().replace(/:/g, "")}`;
  const definition = iconDrawDefinitions[src.split("/").pop()?.replace(/\.svg$/, "") ?? ""];
  if (!definition) return <KoochSvgIcon {...props} src={src} size={size} mirrorInRtl={mirrorInRtl}
    className={className} style={style} aria-label={label} aria-labelledby={labelledBy} aria-hidden={ariaHidden} role={role} />;
  const named = Boolean(label?.trim() || labelledBy?.trim());
  const hidden = ariaHidden ?? (named ? undefined : true);
  const duration = Number.isFinite(animationDuration) && animationDuration > 0 ? animationDuration : 640;
  return <span {...props} aria-label={label} aria-labelledby={labelledBy} aria-hidden={hidden}
    role={role ?? (named && hidden !== true && hidden !== "true" ? "img" : undefined)}
    className={["inline-block shrink-0", sizing.icon, mirrorInRtl && sizing.mirrorInRtl, styles.root, className].filter(Boolean).join(" ")}
    style={{ "--kooch-icon-size": koochIconDimensions[size], "--draw-time": `${duration}ms`, ...style } as CSSProperties}>
    <KoochSvgIcon src={src} className={styles.base} aria-hidden="true" />
    <svg viewBox={definition.viewBox} className={styles.overlay} aria-hidden="true" focusable="false">
      <defs><mask id={maskId} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse"
        x="0" y="0" width="640" height="640" style={{ maskType: "alpha" }}>
        {definition.traces.map((trace, index) => <path key={index} d={trace.d} fill="none" stroke="white"
          strokeWidth={trace.width} strokeLinecap="round" strokeLinejoin="round" pathLength="1"
          className={styles.trace} style={{ "--draw-start": trace.delay, "--draw-span": trace.duration } as CSSProperties} />)}
      </mask></defs>
      <g mask={`url(#${maskId})`} fill="currentColor">
        {definition.paths.map((d, index) => <path key={index} d={d} />)}
      </g>
    </svg>
  </span>;
}
