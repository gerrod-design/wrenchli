import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import wrenchliLogo from "@/assets/wrenchli-logo.jpeg";

/**
 * The Wrenchli logo with a pulse that travels the EKG line cut through
 * the W. The shipped logo is a raster mark, so the heartbeat trace is a
 * vector path traced over the line in the real logo (logo space is
 * 100x100; the trace was read off the asset and visually verified
 * against it). Three modes:
 *
 *  - "intro":   the logo fades in and a bright pulse draws the trace
 *               left to right in about a second, with a soft glow
 *               thump at the spike. Plays once per session (the
 *               layout tracks that via the session helpers below).
 *  - "loading": the trace holds a slow, faint pulse while Pulse data
 *               is loading.
 *  - "still":   the plain logo.
 *
 * Under prefers-reduced-motion every mode renders the static logo.
 */
export const EKG_TRACE_PATH =
  "M28 51.5 L49 51.5 L54 42.5 L57 51.5 L59 53.5 L64.5 34 L70.5 64 L77 42 L81.5 52.5 L97.5 53.5";

/** The spike peak in logo space; the intro's glow thump lands here. */
const SPIKE = { x: 64.5, y: 34 };

const INTRO_SECONDS = 0.95;
/** Share of the trace drawn when the pulse reaches the spike (~44%). */
const SPIKE_DELAY = INTRO_SECONDS * 0.44;

const INTRO_KEY = "pulse-logo-intro-played";

export function pulseIntroPlayed(): boolean {
  try {
    return sessionStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return false;
  }
}

export function markPulseIntroPlayed(): void {
  try {
    sessionStorage.setItem(INTRO_KEY, "1");
  } catch {
    // Private-mode storage failures just replay the intro next mount.
  }
}

export type PulseLogoMode = "intro" | "loading" | "still";

interface PulseLogoProps {
  mode: PulseLogoMode;
  className?: string;
  onIntroComplete?: () => void;
}

export default function PulseLogo({ mode, className = "h-11 w-11", onIntroComplete }: PulseLogoProps) {
  const fmReduceMotion = useReducedMotion();
  // Read the media query directly as well: framer-motion caches its
  // first read, and the direct check keeps the reduced-motion promise
  // true even if the preference flips mid-session.
  const [mqReduceMotion, setMqReduceMotion] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setMqReduceMotion(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  const reduceMotion = fmReduceMotion || mqReduceMotion;
  const effectiveMode: PulseLogoMode = reduceMotion ? "still" : mode;

  return (
    <div className={`relative shrink-0 ${className}`} aria-hidden={effectiveMode === "still" ? undefined : true}>
      {effectiveMode === "intro" ? (
        <motion.img
          src={wrenchliLogo}
          alt="Wrenchli"
          className="h-full w-full rounded-[4px]"
          draggable={false}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
        />
      ) : (
        <img src={wrenchliLogo} alt="Wrenchli" className="h-full w-full rounded-[4px]" draggable={false} />
      )}

      {effectiveMode !== "still" && (
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
          <defs>
            <filter id="pulseEkgGlow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {effectiveMode === "loading" && (
            <>
              <motion.path
                d={EKG_TRACE_PATH}
                stroke="hsl(var(--wrenchli-teal))"
                strokeWidth="6.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ opacity: 0.08 }}
                animate={{ opacity: [0.08, 0.3, 0.08] }}
                transition={{ duration: 2.6, ease: "easeInOut", repeat: Infinity }}
              />
              <motion.path
                d={EKG_TRACE_PATH}
                stroke="hsl(var(--wrenchli-teal))"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ opacity: 0.15 }}
                animate={{ opacity: [0.15, 0.5, 0.15] }}
                transition={{ duration: 2.6, ease: "easeInOut", repeat: Infinity }}
              />
            </>
          )}

          {effectiveMode === "intro" && (
            <>
              {/* Soft teal glow under the travelling pulse */}
              <motion.path
                d={EKG_TRACE_PATH}
                stroke="hsl(var(--wrenchli-teal))"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
                filter="url(#pulseEkgGlow)"
                initial={{ pathLength: 0, opacity: 0.55 }}
                animate={{ pathLength: 1, opacity: 0 }}
                transition={{
                  pathLength: { duration: INTRO_SECONDS, ease: "easeInOut" },
                  opacity: { delay: INTRO_SECONDS - 0.15, duration: 0.3 },
                }}
              />
              {/* The bright trace itself, drawn left to right */}
              <motion.path
                d={EKG_TRACE_PATH}
                stroke="#ffffff"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: INTRO_SECONDS, ease: "easeInOut" }}
                onAnimationComplete={onIntroComplete}
              />
              {/* Glow dot riding the trace */}
              <motion.circle
                r="2.8"
                fill="hsl(170 85% 72%)"
                filter="url(#pulseEkgGlow)"
                initial={{ offsetDistance: "0%", opacity: 1 }}
                animate={{ offsetDistance: "100%", opacity: 0 }}
                transition={{
                  offsetDistance: { duration: INTRO_SECONDS, ease: "easeInOut" },
                  opacity: { delay: INTRO_SECONDS - 0.1, duration: 0.15 },
                }}
                style={{ offsetPath: `path('${EKG_TRACE_PATH}')` }}
              />
              {/* One soft thump as the pulse crosses the spike */}
              <motion.circle
                cx={SPIKE.x}
                cy={SPIKE.y}
                fill="hsl(var(--wrenchli-teal))"
                initial={{ r: 0, opacity: 0 }}
                animate={{ r: [0, 8], opacity: [0.5, 0] }}
                transition={{ delay: SPIKE_DELAY, duration: 0.45, ease: "easeOut" }}
              />
            </>
          )}
        </svg>
      )}
    </div>
  );
}
