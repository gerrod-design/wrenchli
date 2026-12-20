import { useId } from "react";
import { cn } from "@/lib/utils";

// ─── Color palette ──────────────────────────────────────────────
export interface VehicleColor {
  name: string;
  hex: string;
}

export const VEHICLE_COLORS: VehicleColor[] = [
  { name: "Black", hex: "#1a1a1a" },
  { name: "White", hex: "#f5f5f0" },
  { name: "Silver", hex: "#c0c0c0" },
  { name: "Gray", hex: "#6b6b6b" },
  { name: "Charcoal", hex: "#3d3d3d" },
  { name: "Red", hex: "#b91c1c" },
  { name: "Blue", hex: "#1e40af" },
  { name: "Navy", hex: "#1a2744" },
  { name: "Brown", hex: "#6b4226" },
  { name: "Gold/Beige", hex: "#c9a96e" },
  { name: "Green", hex: "#2d5a27" },
  { name: "Orange", hex: "#d95b00" },
];

export const DEFAULT_COLOR = VEHICLE_COLORS[2]; // Silver

// ─── Body type mapping ──────────────────────────────────────────
export type BodyType = "sedan" | "suv" | "truck" | "coupe" | "hatchback" | "convertible" | "wagon" | "van" | "minivan";

const BODY_MAP: Record<string, BodyType> = {
  "sedan": "sedan",
  "saloon": "sedan",
  "sport utility": "suv",
  "suv": "suv",
  "crossover": "suv",
  "cuv": "suv",
  "pickup": "truck",
  "truck": "truck",
  "coupe": "coupe",
  "hatchback": "hatchback",
  "convertible": "convertible",
  "wagon": "wagon",
  "van": "van",
  "cargo van": "van",
  "minivan": "minivan",
  "mini van": "minivan",
};

export function mapBodyClass(bodyClass: string): BodyType {
  const lower = bodyClass.toLowerCase();
  for (const [key, type] of Object.entries(BODY_MAP)) {
    if (lower.includes(key)) return type;
  }
  return "sedan"; // default fallback
}

// ─── Color shading ──────────────────────────────────────────────
/** Shift a #rrggbb color's HSL lightness by `delta` (-1..1), clamped. */
export function shiftLightness(hex: string, delta: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 0xff) / 255;
  const b = (n & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  l = Math.min(0.96, Math.max(0.05, l + delta));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const mid = l - c / 2;
  let rgb: [number, number, number] = [0, 0, 0];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const to = (v: number) =>
    Math.round((v + mid) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(rgb[0])}${to(rgb[1])}${to(rgb[2])}`;
}

/** The four vertical gradient stops for a shaded body in the owner's color. */
export function bodyGradientStops(hex: string): [string, string, string, string] {
  return [
    shiftLightness(hex, 0.14),
    shiftLightness(hex, 0.04),
    shiftLightness(hex, -0.05),
    shiftLightness(hex, -0.12),
  ];
}

function isLightColor(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
}

// ─── Artwork per body type ──────────────────────────────────────
// Drawn in the Direction A sample vocabulary (see
// ~/workspace/tmp/garage-icon/samples/sil-*.svg): a shaded body whose bottom
// edge is cut with real wheel-arch arcs, a segmented glasshouse with pillars,
// door shut lines, handles, a mirror, headlight/taillight hints, a lower
// skirt/cladding band, and spoked wheels. Canvas is 380x120, front of the car
// at the right. The bottom edge of each body sits at its wheels' center line
// so the arch arcs are true semicircles around the wheels.
interface SilhouetteArt {
  body: string;
  /** Glasshouse segments (separate paths so the pillars read). */
  glass: string[];
  /** Door shut lines and panel lines (stroked paths). */
  shutLines: string[];
  /** Door handle positions [x, y]. */
  handles: [number, number][];
  mirror: string;
  headlight: string;
  taillight: string;
  /** Lower cladding / side-skirt band between the arches (filled path). */
  skirt?: string;
  /** Roof rail (stroked path). */
  roofRail?: string;
  /** Pale character line along the flank (stroked path). */
  characterLine?: string;
  wheels: { cx: number; cy: number; r: number }[];
}

const SILHOUETTES: Record<BodyType, SilhouetteArt> = {
  sedan: {
    body: "M30 95 Q19 93 18 78 L19 65 Q21 54 35 48 Q60 38 94 34 Q142 28 196 30 Q252 32 293 45 Q330 51 348 59 Q358 65 357 77 Q356 91 344 95 L308 95 A24 24 0 0 0 260 95 L116 95 A24 24 0 0 0 68 95 Z",
    glass: [
      "M100 47 L104 37 Q140 31 170 31 L170 47 Z",
      "M178 47 L178 31.5 Q232 33 280 45 Q287 47 286 47 Z",
    ],
    shutLines: ["M174 51 L174 89", "M232 51 L232 88"],
    handles: [
      [186, 55],
      [244, 55],
    ],
    mirror: "M284 47 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M338 63 L354 67 Q356 71 354 75 L339 71 Q337 67 338 63 Z",
    taillight: "M20 57 L33 55 L33.5 63 L20.5 64 Z",
    skirt: "M116 95 L260 95 L260 89.5 L116 89.5 Z",
    characterLine: "M42 68 Q190 58 338 64",
    wheels: [
      { cx: 92, cy: 95, r: 17 },
      { cx: 284, cy: 95, r: 17 },
    ],
  },
  suv: {
    body: "M32 98 Q20 96 19 82 L20 58 Q21 46 36 40 L58 28 Q68 21 92 19 L268 15 Q300 15 322 22 L352 36 Q364 42 364 56 L364 80 Q364 94 350 98 L323 98 A25 25 0 0 0 273 98 L115 98 A25 25 0 0 0 65 98 Z",
    glass: [
      "M106 44 L110 27 Q148 21 184 20 L184 44 Z",
      "M192 44 L192 20 L254 19 Q260 19 260 24 L260 44 Z",
      "M268 44 L270 22 Q300 24 326 33 L344 42 Q347 44 344 44 Z",
    ],
    shutLines: ["M188 48 L188 92", "M264 48 L264 92", "M332 50 Q342 70 340 92"],
    handles: [
      [200, 52],
      [276, 52],
    ],
    mirror: "M342 44 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M344 52 L361 58 Q363 62 361 66 L345 60 Q343 56 344 52 Z",
    taillight: "M21 50 L34 46 L34.5 56 L21.5 58 Z",
    skirt: "M115 98 L273 98 L273 92 L115 92 Z",
    roofRail: "M96 22 L300 17",
    wheels: [
      { cx: 90, cy: 98, r: 18 },
      { cx: 298, cy: 98, r: 18 },
    ],
  },
  truck: {
    // Facing right: bed at the rear (left), cab ahead of it, short hood to the nose.
    body: "M28 98 Q18 96 17 84 L17 62 Q17 54 26 54 L168 54 L170 40 Q171 30 182 24 L196 18 Q206 14 224 13 L272 12 Q288 12 296 18 L306 26 Q312 32 313 42 L313 52 L340 54 Q356 55 360 62 L364 74 Q366 90 360 95 Q356 98 346 98 L325 98 A25 25 0 0 0 275 98 L135 98 A25 25 0 0 0 85 98 Z",
    glass: [
      "M196 40 L200 26 Q214 19 240 17.5 L244 17.5 L244 40 Z",
      "M252 40 L252 17.5 Q272 17 286 21 L300 29 Q306 33 305 40 Z",
    ],
    shutLines: ["M248 44 L248 92", "M172 56 L172 92", "M24 64 L164 64"],
    handles: [
      [234, 46],
      [288, 46],
    ],
    mirror: "M302 36 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M344 60 L361 64 Q363 68 361 72 L345 68 Q343 64 344 60 Z",
    taillight: "M18 58 L30 56.5 L30.5 65 L18.5 66 Z",
    skirt: "M135 98 L275 98 L275 92 L135 92 Z",
    wheels: [
      { cx: 110, cy: 98, r: 18 },
      { cx: 300, cy: 98, r: 18 },
    ],
  },
  coupe: {
    body: "M28 95 Q18 93 17 80 L18 69 Q19 60 30 56 L62 49 Q100 34 140 29 Q188 23 226 28 L282 35 Q330 39 352 49 Q362 54 362 65 L362 78 Q362 92 348 95 L314 95 A24 24 0 0 0 266 95 L118 95 A24 24 0 0 0 70 95 Z",
    glass: [
      "M96 53 Q128 37 168 32 L176 32 L172 51 L112 55 Q100 55 96 53 Z",
      "M182 32 Q214 33 242 38 L272 43 Q279 45 278 50 L276 52 L178 51 Z",
    ],
    shutLines: ["M226 55 L226 89", "M300 51 Q312 69 310 89"],
    handles: [[238, 59]],
    mirror: "M280 47 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M334 57 L356 63 Q358 67 356 71 L335 65 Q333 60 334 57 Z",
    taillight: "M19 63 L33 59 L33.5 67 L20 69 Z",
    skirt: "M118 95 L266 95 L266 89.5 L118 89.5 Z",
    characterLine: "M58 70 Q190 61 338 65",
    wheels: [
      { cx: 94, cy: 95, r: 17 },
      { cx: 290, cy: 95, r: 17 },
    ],
  },
  hatchback: {
    body: "M30 95 Q19 93 18 76 L19 64 Q21 54 35 48 Q60 38 94 34 Q142 28 196 30 Q238 32 268 41 L306 55 Q322 61 322 73 L322 79 Q322 91 310 95 L296 95 A24 24 0 0 0 248 95 L114 95 A24 24 0 0 0 66 95 Z",
    glass: [
      "M100 47 L104 37 Q140 31 170 31 L170 47 Z",
      "M178 47 L178 31.5 Q226 33 262 43 Q276 47 274 47 Z",
    ],
    shutLines: ["M174 51 L174 89", "M284 55 Q294 71 292 89"],
    handles: [
      [186, 55],
      [238, 55],
    ],
    mirror: "M272 48 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M300 61 L318 66 Q320 70 318 74 L301 69 Q299 65 300 61 Z",
    taillight: "M20 57 L33 55 L33.5 63 L20.5 64 Z",
    skirt: "M114 95 L248 95 L248 89.5 L114 89.5 Z",
    wheels: [
      { cx: 90, cy: 95, r: 17 },
      { cx: 272, cy: 95, r: 17 },
    ],
  },
  convertible: {
    // The body outline itself rises into the windshield frame; headrest
    // humps sit on the rear deck behind it.
    body: "M30 93 Q19 91 18 77 L19 66 Q20 58 34 53 L80 46 Q120 41 168 40 L176 40 Q188 26 202 25 Q214 25 220 33 L234 44 Q300 46 336 51 Q354 55 355 66 L355 76 Q354 89 342 93 L306 93 A24 24 0 0 0 258 93 L116 93 A24 24 0 0 0 68 93 Z",
    glass: [
      "M184 41 Q193 30 203 29.5 Q211 29.5 215 35 L224 43 Z",
      // Headrest humps on the rear deck (glass fill reads as dark trim).
      "M118 41 q0 -8 7 -8 l5 0 q7 0 7 8 Z",
      "M146 41 q0 -8 7 -8 l5 0 q7 0 7 8 Z",
    ],
    shutLines: ["M246 49 L246 87"],
    handles: [[232, 54]],
    mirror: "M226 45 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M330 55 L350 60 Q352 64 350 68 L331 63 Q329 59 330 55 Z",
    taillight: "M20 59 L33 56 L33.5 63 L20.5 65 Z",
    skirt: "M116 93 L258 93 L258 87.5 L116 87.5 Z",
    characterLine: "M44 66 Q190 57 336 62",
    wheels: [
      { cx: 92, cy: 93, r: 17 },
      { cx: 282, cy: 93, r: 17 },
    ],
  },
  wagon: {
    body: "M32 95 Q20 93 19 78 L20 63 Q21 53 34 48 Q60 38 94 34 Q140 28 205 29 L245 29 Q262 29 276 34 Q306 43 330 49 Q348 53 350 63 L350 78 Q350 91 340 95 L312 95 A24 24 0 0 0 264 95 L118 95 A24 24 0 0 0 70 95 Z",
    glass: [
      "M104 47 L106 37 Q128 33 150 32 L150 47 Z",
      "M158 47 L158 32 L198 31.5 L198 47 Z",
      "M206 47 L206 32 Q246 33 272 40 Q292 45 290 47 Z",
    ],
    shutLines: ["M100 51 L100 89", "M202 51 L202 89"],
    handles: [
      [164, 55],
      [216, 55],
    ],
    mirror: "M288 47 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M330 55 L348 60 Q350 64 348 68 L331 63 Q329 59 330 55 Z",
    taillight: "M21 56 L34 53 L34.5 62 L21.5 63 Z",
    skirt: "M118 95 L264 95 L264 89.5 L118 89.5 Z",
    roofRail: "M112 31.5 L240 28.5",
    wheels: [
      { cx: 94, cy: 95, r: 17 },
      { cx: 288, cy: 95, r: 17 },
    ],
  },
  van: {
    body: "M28 102 Q17 100 16 88 L15 48 Q15 34 28 27 L52 17 Q64 12 88 10 L300 8 Q330 8 350 16 L366 26 Q376 33 376 46 L376 84 Q376 98 362 102 L331 102 A25 25 0 0 0 281 102 L111 102 A25 25 0 0 0 61 102 Z",
    glass: [
      "M118 41 L120 16 Q158 12 204 13 L204 41 Z",
      "M212 41 L212 14 L258 13.5 L258 41 Z",
      "M266 41 L268 16 Q304 15 330 21 L354 31 Q360 35 358 41 Z",
    ],
    shutLines: ["M108 53 L262 53", "M208 45 L208 96", "M262 45 L262 96"],
    handles: [
      [192, 59],
      [246, 59],
    ],
    mirror: "M264 39 q12 -2 13.5 2.5 q0.8 5 -6 6 l-8 0.8 q-2.5 -5.2 0.5 -9.8",
    headlight: "M352 45 L368 51 Q370 56 367 60 L351 53 Q349 49 352 45 Z",
    taillight: "M17 45 L29 42 L29.5 53 L17.5 54 Z",
    skirt: "M111 102 L281 102 L281 96 L111 96 Z",
    wheels: [
      { cx: 86, cy: 102, r: 18 },
      { cx: 306, cy: 102, r: 18 },
    ],
  },
  minivan: {
    body: "M30 100 Q18 98 17 84 L17 52 Q17 40 30 33 L56 21 Q68 15 92 13 L268 10 Q304 10 326 17 L352 28 Q366 34 367 48 L367 80 Q367 96 352 100 L325 100 A25 25 0 0 0 275 100 L113 100 A25 25 0 0 0 63 100 Z",
    glass: [
      "M102 39 L106 23 Q112 17 130 16 L180 15 L180 39 Z",
      "M188 39 L188 15.5 L248 14.5 L248 39 Z",
      "M256 39 L258 17 Q292 15 318 21 L344 31 Q350 35 348 39 Z",
    ],
    shutLines: ["M96 49 L252 49", "M184 43 L184 94", "M252 43 L252 94"],
    handles: [
      [170, 55],
      [238, 55],
    ],
    mirror: "M254 35 q11 -2 12.5 2.5 q0.8 4.5 -5.5 5.5 l-7.5 0.8 q-2.5 -4.8 0.5 -8.8",
    headlight: "M338 39 L360 46 Q362 51 359 55 L337 47 Q335 42 338 39 Z",
    taillight: "M18 41 L31 37 L31.5 47 L18.5 49 Z",
    skirt: "M113 100 L275 100 L275 94 L113 94 Z",
    roofRail: "M106 16 L298 12",
    wheels: [
      { cx: 88, cy: 100, r: 18 },
      { cx: 300, cy: 100, r: 18 },
    ],
  },
};

// ─── Wheel ──────────────────────────────────────────────────────
function WheelSpokes({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const spokes = [0, 1, 2, 3, 4].map((i) => {
    const a = (Math.PI / 180) * (-90 + i * 72);
    const x1 = cx + Math.cos(a) * r * 0.28;
    const y1 = cy + Math.sin(a) * r * 0.28;
    const x2 = cx + Math.cos(a) * r * 0.8;
    const y2 = cy + Math.sin(a) * r * 0.8;
    return (
      <line
        key={i}
        x1={x1.toFixed(1)}
        y1={y1.toFixed(1)}
        x2={x2.toFixed(1)}
        y2={y2.toFixed(1)}
      />
    );
  });
  return (
    <g stroke="#c9ccd1" strokeWidth={Math.max(1.6, r * 0.14)} strokeLinecap="round">
      {spokes}
    </g>
  );
}

// ─── Component ──────────────────────────────────────────────────
interface VehicleSilhouetteProps {
  bodyType?: BodyType | string;
  color?: string; // hex color
  className?: string;
  /** Show scanning animation overlay */
  scanning?: boolean;
}

export default function VehicleSilhouette({
  bodyType = "sedan",
  color = DEFAULT_COLOR.hex,
  className,
  scanning = false,
}: VehicleSilhouetteProps) {
  const type = (Object.keys(SILHOUETTES).includes(bodyType) ? bodyType : "sedan") as BodyType;
  const art = SILHOUETTES[type];
  // Per-instance gradient IDs: multiple silhouettes on one page must never
  // share gradient IDs, or one instance's stops would paint another's body.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const bodyGradId = `vs-body-${uid}`;
  const glassGradId = `vs-glass-${uid}`;
  const scanGradId = `vs-scan-${uid}`;

  const stops = bodyGradientStops(color);
  const light = isLightColor(color);
  const detailStroke = light ? "rgba(0,0,0,0.25)" : "rgba(0,0,0,0.38)";
  const handleFill = light ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.30)";
  const mirrorFill = shiftLightness(color, -0.06);

  return (
    <div className={cn("relative inline-flex items-center justify-center", className)}>
      <svg
        viewBox="0 0 380 120"
        className="w-full h-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Ground shadow */}
        <ellipse cx="192" cy="112" rx="150" ry="5.5" fill="rgba(0,0,0,0.14)" />

        {/* Car body — shaded in the owner's color */}
        <path
          d={art.body}
          fill={`url(#${bodyGradId})`}
          className="transition-[fill] duration-200 ease-out"
          style={{ filter: `drop-shadow(0 2px 4px rgba(0,0,0,0.2))` }}
        />

        {/* Lower skirt / cladding band */}
        {art.skirt && <path d={art.skirt} fill="rgba(0,0,0,0.18)" />}

        {/* Glasshouse — segmented, with pillars */}
        {art.glass.map((d, i) => (
          <path key={i} d={d} fill={`url(#${glassGradId})`} />
        ))}

        {/* Roof rail */}
        {art.roofRail && (
          <path d={art.roofRail} stroke={shiftLightness(color, -0.18)} strokeWidth="2.6" strokeLinecap="round" />
        )}

        {/* Character line */}
        {art.characterLine && (
          <path d={art.characterLine} stroke="rgba(255,255,255,0.13)" strokeWidth="1.8" fill="none" />
        )}

        {/* Door shut lines + panel lines */}
        {art.shutLines.map((d, i) => (
          <path key={i} d={d} stroke={detailStroke} strokeWidth="1.3" fill="none" />
        ))}

        {/* Door handles */}
        {art.handles.map(([x, y], i) => (
          <rect key={i} x={x} y={y} width="15" height="4" rx="2" fill={handleFill} />
        ))}

        {/* Mirror */}
        <path d={art.mirror} fill={mirrorFill} />

        {/* Lights */}
        <path d={art.headlight} fill="#f3ecd8" opacity="0.95" />
        <path d={art.taillight} fill="#c62f3b" />

        {/* Wheels — tire, rim, spokes, hub */}
        {art.wheels.map((w, i) => (
          <g key={i}>
            <circle cx={w.cx} cy={w.cy} r={w.r} fill="#17181a" />
            <circle cx={w.cx} cy={w.cy} r={w.r * 0.6} fill="#3c4046" />
            <WheelSpokes cx={w.cx} cy={w.cy} r={w.r * 0.6} />
            <circle cx={w.cx} cy={w.cy} r={w.r * 0.18} fill="#9fa4ab" />
          </g>
        ))}

        {/* Scanning line */}
        {scanning && (
          <rect className="animate-vehicle-scan" x="0" y="0" width="5" height="120" fill={`url(#${scanGradId})`} />
        )}

        <defs>
          <linearGradient id={bodyGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stops[0]} />
            <stop offset="35%" stopColor={stops[1]} />
            <stop offset="78%" stopColor={stops[2]} />
            <stop offset="100%" stopColor={stops[3]} />
          </linearGradient>
          <linearGradient id={glassGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3a5069" />
            <stop offset="100%" stopColor="#141d29" />
          </linearGradient>
          <linearGradient id={scanGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="transparent" />
            <stop offset="40%" stopColor="hsl(170, 73%, 36%)" stopOpacity="0.5" />
            <stop offset="60%" stopColor="hsl(170, 73%, 36%)" stopOpacity="0.5" />
            <stop offset="100%" stopColor="transparent" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}
