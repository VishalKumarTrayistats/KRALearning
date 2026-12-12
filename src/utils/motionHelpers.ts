export const MOTION_EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const MOTION_BUDGET = {
  pageEnterSec: 0.22,
  pageExitSec: 0.14,
  drawerEnterSec: 0.24,
  modalEnterSec: 0.2,
  cardStaggerSec: 0.035,
  cardMaxDelaySec: 0.24,
  countUpSec: 0.55,
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Clamps parallax travel percentage to keep GPU-composited scroll layers subtle and legible.
 */
export function clampParallaxIntensity(intensity: number): number {
  if (!Number.isFinite(intensity)) return 0;
  return Math.max(-24, Math.min(24, intensity));
}

/**
 * Computes bounded stagger delay so large grids never feel sluggish.
 */
export function computeStaggerDelay(index: number, stepSec = MOTION_BUDGET.cardStaggerSec): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  const raw = index * Math.max(0, stepSec);
  return Math.min(MOTION_BUDGET.cardMaxDelaySec, Number(raw.toFixed(4)));
}

/**
 * Computes subtle normalized pointer parallax offset (-1..1 -> bounded pixels).
 */
export function computePointerParallax(
  clientPos: number,
  viewportSpan: number,
  maxOffsetPx = 10,
): number {
  if (!Number.isFinite(clientPos) || !Number.isFinite(viewportSpan) || viewportSpan <= 0) {
    return 0;
  }
  const normalized = Math.max(-1, Math.min(1, (clientPos / viewportSpan) * 2 - 1));
  const boundedMax = Math.max(0, Math.min(18, maxOffsetPx));
  return Number((normalized * boundedMax).toFixed(2));
}

export function formatAnimatedNumber(
  value: number,
  options?: { decimals?: number; suffix?: string; prefix?: string },
): string {
  const decimals = options?.decimals ?? 0;
  const safeVal = Number.isFinite(value) ? value : 0;
  const formatted =
    decimals > 0
      ? safeVal.toFixed(decimals)
      : Math.round(safeVal).toLocaleString();
  return `${options?.prefix ?? ''}${formatted}${options?.suffix ?? ''}`;
}

/**
 * Scales pointer parallax offsets by depth layer factor (e.g. back 0.6x, mid 1.0x, front -1.35x).
 */
export function computeLayeredParallax(
  baseX: number,
  baseY: number,
  depthFactor: number,
): { x: number; y: number } {
  if (!Number.isFinite(baseX) || !Number.isFinite(baseY) || !Number.isFinite(depthFactor)) {
    return { x: 0, y: 0 };
  }
  const boundedFactor = Math.max(-2, Math.min(2, depthFactor));
  return {
    x: Number((baseX * boundedFactor).toFixed(2)),
    y: Number((baseY * boundedFactor).toFixed(2)),
  };
}

export function resolveSliderTone(score: number): {
  fillHex: string;
  textClass: string;
} {
  const safe = Number.isFinite(score) ? score : 0;
  if (safe >= 80) {
    return { fillHex: '#059669', textClass: 'text-emerald-700' };
  }
  if (safe >= 60) {
    return { fillHex: '#D97706', textClass: 'text-amber-700' };
  }
  return { fillHex: '#DC2626', textClass: 'text-red-700' };
}

export interface ScrollSectionRect {
  id: string;
  top: number;
  bottom: number;
}

/**
 * Deterministic scroll-spy helper: picks the last section whose top crossed the focal threshold,
 * or null when user is still above all sections (e.g. inside the hero).
 */
export function resolveActiveScrollSection(
  sections: ScrollSectionRect[],
  anchorLinePx = 220,
): string | null {
  if (sections.length === 0) return null;
  let activeId: string | null = null;
  for (const sec of sections) {
    if (sec.top <= anchorLinePx && sec.bottom > 80) {
      activeId = sec.id;
    }
  }
  return activeId;
}

