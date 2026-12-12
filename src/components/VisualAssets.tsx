import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { BarChart3, Code2, Cpu, GitBranch, Lock, Plug, ShieldCheck, Terminal } from 'lucide-react';
import { clampParallaxIntensity, prefersReducedMotion } from '../utils/motionHelpers';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

export const STUDIO_VISUALS = {
  heroArchitecture: '/src/assets/images/hero_code_architecture_1796981147793.jpg',
  cleanShield: '/src/assets/images/empty_clean_code_shield_1796981151514.jpg',
  analyticsPrism: '/src/assets/images/analytics_telemetry_prism_1796981150369.jpg',
  integrationsBridge: '/src/assets/images/integrations_pipeline_bridge_1796981152152.jpg',
  twopassPipeline: '/src/assets/images/infographic_twopass_pipeline_1797003250254.jpg',
  astGraph: '/src/assets/images/infographic_ast_graph_1797003248514.jpg',
  workbenchInspector: '/src/assets/images/workbench_code_inspector_1797003252948.jpg',
  readonlyVault: '/src/assets/images/readonly_vault_shield_1797003254507.jpg',
} as const;

export type StudioVisualKey = keyof typeof STUDIO_VISUALS;

const FALLBACK_META: Record<
  StudioVisualKey,
  { icon: React.ReactNode; label: string; gradient: string }
> = {
  heroArchitecture: {
    icon: <Code2 className="w-6 h-6 text-slate-700" />,
    label: 'Architecture Inspection Engine',
    gradient: 'from-slate-100 via-blue-50/70 to-slate-200/70',
  },
  cleanShield: {
    icon: <ShieldCheck className="w-6 h-6 text-emerald-700" />,
    label: 'Verified Code Quality',
    gradient: 'from-slate-100 via-emerald-50/60 to-slate-200/60',
  },
  analyticsPrism: {
    icon: <BarChart3 className="w-6 h-6 text-blue-700" />,
    label: 'Engineering Analytics',
    gradient: 'from-slate-100 via-blue-50/60 to-slate-200/70',
  },
  integrationsBridge: {
    icon: <Plug className="w-6 h-6 text-slate-700" />,
    label: 'Read-Only Pipeline Mesh',
    gradient: 'from-slate-100 via-slate-200/70 to-blue-50/60',
  },
  twopassPipeline: {
    icon: <Cpu className="w-6 h-6 text-blue-400" />,
    label: 'Two-Pass Verification Lenses',
    gradient: 'from-slate-900 via-slate-800 to-blue-950',
  },
  astGraph: {
    icon: <GitBranch className="w-6 h-6 text-blue-700" />,
    label: 'Cross-File AST Dependency Graph',
    gradient: 'from-slate-100 via-blue-50/70 to-slate-200/80',
  },
  workbenchInspector: {
    icon: <Terminal className="w-6 h-6 text-slate-300" />,
    label: 'VS Code Dark+ Code Inspector',
    gradient: 'from-slate-950 via-slate-900 to-slate-800',
  },
  readonlyVault: {
    icon: <Lock className="w-6 h-6 text-emerald-400" />,
    label: 'Strict Read-Only Vault',
    gradient: 'from-slate-950 via-slate-900 to-emerald-950',
  },
};

export const ArtSurface: React.FC<{
  visual: StudioVisualKey;
  alt: string;
  className?: string;
  imgClassName?: string;
  parallax?: number;
  priority?: boolean;
}> = ({
  visual,
  alt,
  className = '',
  imgClassName = '',
  parallax = 0,
  priority = false,
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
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
          loading={priority ? 'eager' : 'lazy'}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center">
          <div className="w-11 h-11 rounded-xl bg-white/90 border border-slate-200 flex items-center justify-center">
            {fallback.icon}
          </div>
          <span className="text-xs font-medium text-slate-600">{fallback.label}</span>
        </div>
      )}
    </div>
  );
};

export const PageVisualBanner: React.FC<{
  visual: StudioVisualKey;
  alt: string;
  eyebrow: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
}> = ({ visual, alt, eyebrow, title, description, actions, meta }) => (
  <section className="relative bg-white border border-slate-200/90 rounded-2xl overflow-hidden mb-6">
    <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
      <div className="lg:col-span-8 p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-blue-700">{eyebrow}</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
            {title}
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">{description}</p>
        </div>

        {(actions || meta) && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
            {meta && <div className="text-xs text-slate-500">{meta}</div>}
          </div>
        )}
      </div>

      <div className="hidden lg:block lg:col-span-4 relative border-l border-slate-200/80 min-h-[152px]">
        <ArtSurface
          visual={visual}
          alt={alt}
          parallax={10}
          className="absolute inset-0 w-full h-full"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-white/75 to-transparent"
        />
      </div>
    </div>
  </section>
);
