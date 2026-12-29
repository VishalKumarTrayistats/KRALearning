import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AnimatePresence, motion } from 'motion/react';
import {
  MOTION_BUDGET,
  MOTION_EASE_OUT,
  clampParallaxIntensity,
  computeStaggerDelay,
  formatAnimatedNumber,
  prefersReducedMotion,
} from '../../utils/motionHelpers.js';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

/**
 * Smooth, snappy page-level crossfade + subtle GPU vertical glide for route switches.
 */
export const PageTransitionStage = ({ pageKey, children }) => (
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
export const MotionCard = ({ index = 0, className = '', children }) => (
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
export const AnimatedMetricValue = ({ value, decimals = 0, prefix = '', suffix = '', className = '' }) => {
  const [display, setDisplay] = useState(() =>
    formatAnimatedNumber(value, { decimals, prefix, suffix }),
  );
  const prevValueRef = useRef(0);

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
export const GsapParallaxLayer = ({ speed = 12, className = '', children }) => {
  const ref = useRef(null);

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
export const GsapScrollReveal = ({ className = '', children, yOffset = 18 }) => {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (prefersReducedMotion() || !el) return;

    // If element is already visible or above the current scroll position (e.g. anchor jump), keep visible
    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.96) return;

    const ctx = gsap.context(() => {
      const tween = gsap.fromTo(
        el,
        { opacity: 0, y: Math.min(28, Math.max(6, yOffset)) },
        {
          opacity: 1,
          y: 0,
          duration: 0.4,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
          paused: true,
        },
      );

      ScrollTrigger.create({
        trigger: el,
        start: 'top 94%',
        once: true,
        onEnter: () => tween.play(),
        onEnterBack: () => tween.progress(1),
        onLeave: () => tween.progress(1),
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

