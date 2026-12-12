import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AnimatePresence, motion, useMotionTemplate, useMotionValue } from 'motion/react';
import {
  MOTION_BUDGET,
  MOTION_EASE_OUT,
  clampParallaxIntensity,
  computeStaggerDelay,
  formatAnimatedNumber,
  prefersReducedMotion,
} from '../utils/motionHelpers';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

/**
 * Smooth, snappy page-level crossfade + subtle GPU vertical glide for route switches.
 */
export const PageTransitionStage: React.FC<{
  pageKey: string;
  children: React.ReactNode;
}> = ({ pageKey, children }) => (
  <AnimatePresence mode="wait" initial={false}>
    <motion.div
      key={pageKey}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }}
      exit={{ opacity: 0, y: -4 }}
      transition={{
        duration: MOTION_BUDGET.pageEnterSec,
        ease: MOTION_EASE_OUT,
      }}
    >
      {children}
    </motion.div>
  </AnimatePresence>
);

/**
 * GPU-only entrance motion for cards or content blocks with bounded stagger delay.
 */
export const MotionCard: React.FC<{
  index?: number;
  className?: string;
  children: React.ReactNode;
}> = ({ index = 0, className = '', children }) => (
  <motion.div
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{
      duration: 0.24,
      delay: computeStaggerDelay(index),
      ease: MOTION_EASE_OUT,
    }}
    className={className}
  >
    {children}
  </motion.div>
);

/**
 * Smooth GSAP numeric counter for dashboard KPI cards and analytics metrics.
 * Respects prefers-reduced-motion and renders exact value immediately when reduced motion is enabled.
 */
export const AnimatedMetricValue: React.FC<{
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}> = ({ value, decimals = 0, prefix = '', suffix = '', className = '' }) => {
  const [display, setDisplay] = useState<string>(() =>
    formatAnimatedNumber(value, { decimals, prefix, suffix }),
  );
  const prevValueRef = useRef<number>(0);

  useEffect(() => {
    if (!Number.isFinite(value)) {
      setDisplay('—');
      return;
    }
    if (prefersReducedMotion()) {
      prevValueRef.current = value;
      setDisplay(formatAnimatedNumber(value, { decimals, prefix, suffix }));
      return;
    }

    const proxy = { val: prevValueRef.current };
    const tween = gsap.to(proxy, {
      val: value,
      duration: MOTION_BUDGET.countUpSec,
      ease: 'power2.out',
      onUpdate: () => {
        setDisplay(formatAnimatedNumber(proxy.val, { decimals, prefix, suffix }));
      },
      onComplete: () => {
        prevValueRef.current = value;
        setDisplay(formatAnimatedNumber(value, { decimals, prefix, suffix }));
      },
    });

    return () => {
      tween.kill();
    };
  }, [value, decimals, prefix, suffix]);

  return <span className={`tabular-nums ${className}`}>{display}</span>;
};

/**
 * GSAP ScrollTrigger parallax wrapper using transform-only yPercent scrubbing.
 */
export const GsapParallaxLayer: React.FC<{
  speed?: number;
  className?: string;
  children: React.ReactNode;
}> = ({ speed = 12, className = '', children }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const clamped = clampParallaxIntensity(speed);
    if (clamped === 0 || prefersReducedMotion() || !ref.current) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        ref.current,
        { yPercent: -clamped * 0.35 },
        {
          yPercent: clamped * 0.35,
          ease: 'none',
          scrollTrigger: {
            trigger: ref.current,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.55,
          },
        },
      );
    }, ref);

    return () => ctx.revert();
  }, [speed]);

  return (
    <div ref={ref} className={`will-change-transform ${className}`}>
      {children}
    </div>
  );
};

/**
 * Subtle below-the-fold GSAP reveal that never locks content invisible if ScrollTrigger doesn't fire.
 */
export const GsapScrollReveal: React.FC<{
  className?: string;
  children: React.ReactNode;
  yOffset?: number;
}> = ({ className = '', children, yOffset = 18 }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prefersReducedMotion() || !ref.current) return;

    const ctx = gsap.context(() => {
      gsap.from(ref.current, {
        opacity: 0,
        y: Math.min(28, Math.max(6, yOffset)),
        duration: 0.42,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: ref.current,
          start: 'top 90%',
          once: true,
        },
      });
    }, ref);

    return () => ctx.revert();
  }, [yOffset]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
};

/**
 * Cursor-tracking soft radial highlight surface powered by Framer Motion motion values (GPU-only).
 */
export const SpotlightCard: React.FC<{
  tone?: 'light' | 'dark';
  className?: string;
  children: React.ReactNode;
  hoverLift?: number;
}> = ({ tone = 'light', className = '', children, hoverLift = 0 }) => {
  const mouseX = useMotionValue(-300);
  const mouseY = useMotionValue(-300);
  const [hovered, setHovered] = useState(false);

  const glowColor =
    tone === 'dark' ? 'rgba(59, 130, 246, 0.14)' : 'rgba(37, 99, 235, 0.065)';
  const spotlightBg = useMotionTemplate`radial-gradient(360px circle at ${mouseX}px ${mouseY}px, ${glowColor}, transparent 75%)`;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReducedMotion()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
  };

  return (
    <motion.div
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      whileHover={hoverLift !== 0 ? { y: hoverLift } : undefined}
      transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
      className={`relative overflow-hidden ${className}`}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          background: spotlightBg,
          opacity: hovered ? 1 : 0,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
};

/**
 * Subtle architectural dot-grid + soft radial wash with GSAP scroll-scrubbed vertical drift for dark bands.
 */
export const DarkGridParallaxBackdrop: React.FC = () => {
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prefersReducedMotion() || !gridRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        gridRef.current,
        { yPercent: -7 },
        {
          yPercent: 7,
          ease: 'none',
          scrollTrigger: {
            trigger: gridRef.current?.parentElement ?? gridRef.current,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.7,
          },
        },
      );
    }, gridRef);
    return () => ctx.revert();
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      <div
        ref={gridRef}
        className="absolute -inset-y-16 inset-x-0 opacity-[0.22]"
        style={{
          backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.38) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 65% 45% at 50% 0%, rgba(37, 99, 235, 0.12), transparent 70%)',
        }}
      />
    </div>
  );
};

/**
 * GSAP ScrollTrigger diagonal stagger reveal for Bento grids.
 */
export const GsapStaggerGrid: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className = '', children }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prefersReducedMotion() || !containerRef.current) return;
    const items = containerRef.current.querySelectorAll('.stagger-item');
    if (items.length === 0) return;

    const ctx = gsap.context(() => {
      gsap.from(items, {
        opacity: 0,
        y: 18,
        duration: 0.42,
        stagger: 0.055,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: containerRef.current,
          start: 'top 86%',
          once: true,
        },
      });
    }, containerRef);

    return () => ctx.revert();
  }, []);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
};
