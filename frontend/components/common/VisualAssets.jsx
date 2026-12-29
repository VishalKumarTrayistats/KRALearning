import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { BarChart3, Code2, Cpu, GitBranch, Lock, Plug, ShieldCheck, Terminal } from 'lucide-react';
import { clampParallaxIntensity, prefersReducedMotion } from '../../utils/motionHelpers.js';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

export const STUDIO_VISUALS = {
  brandLogo: '/assets/images/trayistats_emoji_logo_1797079659154.jpg',
  fcAstScan: '/assets/images/fc_infographic_ast_scan_1797095168273.jpg',
  fcTwoPass: '/assets/images/fc_infographic_twopass_verify_1797095169786.jpg',
  fcReadOnlyVault: '/assets/images/fc_infographic_readonly_vault_1797095170121.jpg',
  heroArchitecture: '/assets/images/hero_code_architecture_1796981147793.jpg',
  cleanShield: '/assets/images/empty_clean_code_shield_1796981151514.jpg',
  analyticsPrism: '/assets/images/analytics_telemetry_prism_1796981150369.jpg',
  integrationsBridge: '/assets/images/integrations_pipeline_bridge_1796981152152.jpg',
  workbenchInspector: '/assets/images/workbench_code_inspector_1797003252948.jpg',
};

const FALLBACK_META = {
  brandLogo: {
    icon: <ShieldCheck className="w-5 h-5 text-[#01D676]" />,
    label: 'Trayistats Code Reviewer',
    gradient: 'from-[#141523] via-[#1D1E30] to-[#01D676]/20',
  },
  fcAstScan: {
    icon: <GitBranch className="w-6 h-6 text-[#01D676]" />,
    label: 'Local Babel AST Scanner',
    gradient: 'from-[#141523] via-[#1B1D30] to-emerald-950/50',
  },
  fcTwoPass: {
    icon: <Cpu className="w-6 h-6 text-[#01D676]" />,
    label: 'Two-Pass Verification Optics',
    gradient: 'from-[#141523] via-[#1B1D30] to-emerald-950/50',
  },
  fcReadOnlyVault: {
    icon: <Lock className="w-6 h-6 text-[#01D676]" />,
    label: 'Read-Only Security Vault',
    gradient: 'from-[#141523] via-[#1B1D30] to-emerald-950/60',
  },
  heroArchitecture: {
    icon: <Code2 className="w-6 h-6 text-primary" />,
    label: 'Architecture Inspection Engine',
    gradient: 'from-base-200 via-primary/10 to-base-300',
  },
  cleanShield: {
    icon: <ShieldCheck className="w-6 h-6 text-success" />,
    label: 'Verified Code Quality',
    gradient: 'from-base-200 via-success/10 to-base-300',
  },
  analyticsPrism: {
    icon: <BarChart3 className="w-6 h-6 text-info" />,
    label: 'Engineering Analytics',
    gradient: 'from-base-200 via-info/10 to-base-300',
  },
  integrationsBridge: {
    icon: <Plug className="w-6 h-6 text-primary" />,
    label: 'Read-Only Pipeline Mesh',
    gradient: 'from-base-200 via-base-300 to-primary/10',
  },
  workbenchInspector: {
    icon: <Terminal className="w-6 h-6 text-slate-300" />,
    label: 'VS Code Dark+ Code Inspector',
    gradient: 'from-slate-950 via-slate-900 to-slate-800',
  },
};

export const ArtSurface = ({
  visual,
  alt,
  className = '',
  imgClassName = '',
  parallax = 0,
  priority = false,
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const wrapRef = useRef(null);
  const imgRef = useRef(null);
  const fallback = FALLBACK_META[visual];
  const src = STUDIO_VISUALS[visual];

  useEffect(() => {
    const intensity = clampParallaxIntensity(parallax);
    if (intensity === 0 || prefersReducedMotion() || !wrapRef.current || !imgRef.current) {
      return;
    }
    const ctx = gsap.context(() => {
      gsap.fromTo(
        imgRef.current,
        { yPercent: -intensity * 0.45, scale: 1.08 },
        {
          yPercent: intensity * 0.45,
          scale: 1.08,
          ease: 'none',
          scrollTrigger: {
            trigger: wrapRef.current,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.6,
          },
        },
      );
    }, wrapRef);
    return () => ctx.revert();
  }, [parallax]);

  return (
    <div
      ref={wrapRef}
      className={`relative overflow-hidden bg-gradient-to-br ${fallback.gradient} ${className}`}
    >
      {!failed ? (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center">
          <div className="w-11 h-11 rounded-xl bg-base-100/90 border border-base-300 flex items-center justify-center">
            {fallback.icon}
          </div>
          <span className="text-xs font-medium text-base-content/70">{fallback.label}</span>
        </div>
      )}
    </div>
  );
};

export const PageVisualBanner = ({ visual, alt, eyebrow, title, description, actions, meta }) => (
  <section className="relative bg-base-100 text-base-content border border-base-300 rounded-2xl overflow-hidden mb-6">
    <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
      <div className="lg:col-span-8 p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-primary">{eyebrow}</p>
          <h1 className="text-2xl font-bold tracking-tight text-base-content leading-tight [text-wrap:balance]">
            {title}
          </h1>
          <p className="text-sm text-base-content/70 max-w-2xl leading-relaxed">{description}</p>
        </div>

        {(actions || meta) && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
            {meta && <div className="text-xs text-base-content/60">{meta}</div>}
          </div>
        )}
      </div>

      <div className="hidden lg:block lg:col-span-4 relative border-l border-base-300 min-h-[152px]">
        <ArtSurface
          visual={visual}
          alt={alt}
          parallax={10}
          className="absolute inset-0 w-full h-full"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-base-100/75 to-transparent"
        />
      </div>
    </div>
  </section>
);
