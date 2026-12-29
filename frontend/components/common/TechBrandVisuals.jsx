import React from 'react';

/**
 * Official Trayistats Code Reviewer Brand Emblem (Geometric Shield + Code Pulse)
 */
export const TrayistatsBrandLogo = ({ size = 'md', showText = true, subtitle }) => {
  const boxSize =
    size === 'sm' ? 'w-7 h-7 rounded-lg' : size === 'lg' ? 'w-11 h-11 rounded-xl' : 'w-9 h-9 rounded-xl';
  const svgSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

  return (
    <div className="inline-flex items-center gap-2.5 min-w-0">
      <div
        className={`${boxSize} bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white flex items-center justify-center shadow-xs border border-blue-500/30 shrink-0`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" className={svgSize}>
          <path
            d="M12 2L4 5.4V11.2C4 16.4 7.4 21.1 12 22.5C16.6 21.1 20 16.4 20 11.2V5.4L12 2Z"
            stroke="#60A5FA"
            strokeWidth="1.75"
            fill="#1E3A8A"
            fillOpacity="0.35"
          />
          <path
            d="M9.2 9.5L6.8 12L9.2 14.5M14.8 9.5L17.2 12L14.8 14.5"
            stroke="#F8FAFC"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M12.9 8.5L11.1 15.5"
            stroke="#34D399"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      </div>
      {showText && (
        <div className="min-w-0">
          {size === 'sm' ? (
            <div className="leading-tight">
              <div className="font-extrabold text-[13px] tracking-tight text-base-content">
                Trayistats
              </div>
              <div className="font-semibold text-[10.5px] tracking-tight text-primary">
                Code Reviewer
              </div>
            </div>
          ) : (
            <>
              <div className="font-bold text-[14px] tracking-tight text-base-content leading-tight">
                Trayistats Code Reviewer
              </div>
              {subtitle && (
                <div className="text-[10.5px] font-medium text-base-content/60 truncate">{subtitle}</div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Circular Radial Quality Score Ring Gauge (0 - 100)
 */
export const QualityScoreRingGauge = ({ score, size = 68 }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    clamped >= 80 ? 'var(--color-success)' : clamped >= 60 ? 'var(--color-warning)' : 'var(--color-error)';
  const trackColor = 'color-mix(in oklab, var(--color-base-content) 14%, transparent)';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`Quality score ${clamped} out of 100`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-base font-black font-mono tabular-nums text-base-content">
          {clamped}
        </span>
        <span className="text-[9px] font-bold uppercase text-base-content/50 mt-0.5">/ 100</span>
      </div>
    </div>
  );
};

export function detectFindingTechStacks(finding) {
  const text = `${finding.filePath || ''} ${finding.title || ''} ${finding.description || ''} ${
    finding.suggestedFixBefore || ''
  } ${finding.suggestedFixAfter || ''}`.toLowerCase();

  const stacks = [];

  if (
    text.includes('rabbitmq') ||
    text.includes('amqplib') ||
    text.includes('channel.consume') ||
    text.includes('channel.prefetch') ||
    text.includes('dlq')
  ) {
    stacks.push('rabbitmq');
  }
  if (
    text.includes('mssql') ||
    text.includes('sql.') ||
    text.includes('request.query') ||
    text.includes('.input(') ||
    text.includes('select ') ||
    text.includes('sql injection')
  ) {
    stacks.push('mssql');
  }
  if (
    text.includes('mongoose') ||
    text.includes('mongodb') ||
    text.includes('.find(') ||
    text.includes('.lean()')
  ) {
    stacks.push('mongodb');
  }
  if (
    text.includes('react') ||
    text.includes('.tsx') ||
    text.includes('.jsx') ||
    text.includes('usememo') ||
    text.includes('useeffect')
  ) {
    stacks.push('react');
  }
  if (
    text.includes('express') ||
    text.includes('req.body') ||
    text.includes('req.params') ||
    text.includes('app.get') ||
    text.includes('app.post') ||
    text.includes('app.delete')
  ) {
    stacks.push('express');
  }
  if (
    text.includes('node') ||
    text.includes('event loop') ||
    text.includes('worker') ||
    text.includes('async') ||
    text.includes('fetch(')
  ) {
    stacks.push('nodejs');
  }
  if ((finding.filePath || '').endsWith('.ts') || (finding.filePath || '').endsWith('.tsx')) {
    stacks.push('typescript');
  } else if ((finding.filePath || '').endsWith('.js') || (finding.filePath || '').endsWith('.jsx')) {
    stacks.push('javascript');
  }

  if (stacks.length === 0) {
    stacks.push('nodejs');
  }
  return Array.from(new Set(stacks)).slice(0, 3);
}

const STACK_META = {
  nodejs: {
    label: 'Node.js',
    bgClass: 'bg-success/10',
    textClass: 'text-success',
    borderClass: 'border-success/25',
    icon: (
      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none">
        <path
          d="M8 1.5L13.5 4.7V11.3L8 14.5L2.5 11.3V4.7L8 1.5Z"
          fill="#16A34A"
          fillOpacity="0.2"
          stroke="#16A34A"
          strokeWidth="1.4"
        />
        <circle cx="8" cy="8" r="2" fill="#16A34A" />
      </svg>
    ),
  },
  react: {
    label: 'React',
    bgClass: 'bg-info/10',
    textClass: 'text-info',
    borderClass: 'border-info/25',
    icon: (
      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none">
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" stroke="#0284C7" strokeWidth="1.2" />
        <ellipse
          cx="8"
          cy="8"
          rx="6.2"
          ry="2.4"
          transform="rotate(60 8 8)"
          stroke="#0284C7"
          strokeWidth="1.2"
        />
        <ellipse
          cx="8"
          cy="8"
          rx="6.2"
          ry="2.4"
          transform="rotate(120 8 8)"
          stroke="#0284C7"
          strokeWidth="1.2"
        />
        <circle cx="8" cy="8" r="1.2" fill="#0284C7" />
      </svg>
    ),
  },
  rabbitmq: {
    label: 'RabbitMQ',
    bgClass: 'bg-warning/10',
    textClass: 'text-warning',
    borderClass: 'border-warning/25',
    icon: (
      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none">
        <path
          d="M3 2.5H5.5V7H7V2.5H9.5V7H13V13.5H3V2.5Z"
          fill="#EA580C"
          fillOpacity="0.2"
          stroke="#EA580C"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <circle cx="9.8" cy="10.2" r="1.2" fill="#EA580C" />
      </svg>
    ),
  },
  mssql: {
    label: 'MSSQL Server',
    bgClass: 'bg-error/10',
    textClass: 'text-error',
    borderClass: 'border-error/25',
    icon: (
      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none">
        <ellipse cx="8" cy="3.8" rx="5" ry="1.8" stroke="#EF4444" strokeWidth="1.3" />
        <path
          d="M3 3.8V12.2C3 13.2 5.2 14 8 14C10.8 14 13 13.2 13 12.2V3.8"
          stroke="#EF4444"
          strokeWidth="1.3"
        />
        <path
          d="M3 8C3 9 5.2 9.8 8 9.8C10.8 9.8 13 9 13 8"
          stroke="#EF4444"
          strokeWidth="1.3"
        />
      </svg>
    ),
  },
  mongodb: {
    label: 'MongoDB',
    bgClass: 'bg-success/10',
    textClass: 'text-success',
    borderClass: 'border-success/25',
    icon: (
      <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" fill="none">
        <path
          d="M8 1.5C8 1.5 4.2 5 4.2 9.1C4.2 11.7 6 13.5 8 14.2C10 13.5 11.8 11.7 11.8 9.1C11.8 5 8 1.5 8 1.5Z"
          fill="#10B981"
          fillOpacity="0.25"
          stroke="#10B981"
          strokeWidth="1.3"
        />
      </svg>
    ),
  },
  express: {
    label: 'Express API',
    bgClass: 'bg-base-200',
    textClass: 'text-base-content',
    borderClass: 'border-base-300',
    icon: (
      <span className="font-mono text-[9px] font-black bg-neutral text-neutral-content px-1 rounded">
        EX
      </span>
    ),
  },
  typescript: {
    label: 'TypeScript',
    bgClass: 'bg-info/10',
    textClass: 'text-info',
    borderClass: 'border-info/25',
    icon: (
      <span className="font-mono text-[9px] font-black bg-info text-info-content px-1 rounded">
        TS
      </span>
    ),
  },
  javascript: {
    label: 'JavaScript',
    bgClass: 'bg-warning/10',
    textClass: 'text-warning',
    borderClass: 'border-warning/25',
    icon: (
      <span className="font-mono text-[9px] font-black bg-warning text-warning-content px-1 rounded">
        JS
      </span>
    ),
  },
  github: {
    label: 'GitHub',
    bgClass: 'bg-base-200',
    textClass: 'text-base-content',
    borderClass: 'border-base-300',
    icon: <span className="text-[11px]">🐙</span>,
  },
  gemini: {
    label: 'Gemini AI',
    bgClass: 'bg-secondary/10',
    textClass: 'text-secondary',
    borderClass: 'border-secondary/25',
    icon: <span className="text-[11px]">✨</span>,
  },
  openai: {
    label: 'OpenAI',
    bgClass: 'bg-accent/10',
    textClass: 'text-accent',
    borderClass: 'border-accent/25',
    icon: <span className="text-[11px]">🧠</span>,
  },
};

export const TechStackBadge = ({ stack }) => {
  const meta = STACK_META[stack];
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold border ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
    >
      {meta.icon}
      <span>{meta.label}</span>
    </span>
  );
};

export function getSemanticSeverityEmoji(severity) {
  switch (severity) {
    case 'critical':
      return { emoji: '🚨', label: 'CRITICAL' };
    case 'high':
      return { emoji: '⚡', label: 'HIGH' };
    case 'medium':
      return { emoji: '🛠️', label: 'MEDIUM' };
    case 'low':
      return { emoji: '📌', label: 'LOW' };
    default:
      return { emoji: 'ℹ️', label: 'INFO' };
  }
}

/**
 * Visual Architecture Layer Flow Breadcrumb highlighting the exact impacted component
 */
export const ArchitecturePipelineBreadcrumb = ({ finding }) => {
  const stacks = detectFindingTechStacks(finding);
  const hasRmq = stacks.includes('rabbitmq');
  const hasDb = stacks.includes('mssql') || stacks.includes('mongodb');
  const hasReact = stacks.includes('react');
  const hasApi = stacks.includes('express');

  const steps = [
    {
      id: 'client',
      icon: '⚛️',
      label: 'React UI',
      active: hasReact,
    },
    {
      id: 'api',
      icon: '🌐',
      label: 'Express API',
      active: hasApi || (!hasReact && !hasRmq && !hasDb),
    },
    {
      id: 'queue',
      icon: '🐇',
      label: 'RabbitMQ Consumer',
      active: hasRmq,
    },
    {
      id: 'db',
      icon: '🗄️',
      label: stacks.includes('mongodb') ? 'MongoDB' : 'MSSQL Database',
      active: hasDb,
    },
  ];

  return (
    <div
      className="inline-flex items-center gap-1 flex-wrap text-[10.5px]"
      aria-label="Architecture impact layer"
    >
      <span className="text-base-content/50 font-semibold mr-0.5">Layer:</span>
      {steps.map((step, idx) => (
        <React.Fragment key={step.id}>
          {idx > 0 && <span className="text-base-content/35">→</span>}
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
              step.active
                ? 'bg-error/10 text-error border-error/30 font-bold'
                : 'bg-base-200 text-base-content/55 border-base-300 font-medium'
            }`}
          >
            <span>{step.icon}</span>
            <span>{step.label}</span>
          </span>
        </React.Fragment>
      ))}
    </div>
  );
};

/**
 * Visual Before-vs-After Runtime Risk & Complexity Meter
 */
export const VisualLoadComparisonMeter = ({ severity, metricDelta }) => {
  const oldRiskPct =
    severity === 'critical' ? 96 : severity === 'high' ? 84 : severity === 'medium' ? 64 : 42;
  const newRiskPct = 14;

  return (
    <div className="mt-2 pt-2 border-t border-success/25 space-y-1.5 text-[10.5px]">
      <div className="flex items-center justify-between font-semibold text-base-content/75">
        <span>📊 Runtime Risk &amp; Complexity Load Comparison</span>
        <span className="font-mono text-success">{metricDelta}</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="w-20 font-semibold text-error shrink-0">❌ Old Code</span>
          <div className="flex-1 h-2 bg-error/15 rounded-full overflow-hidden">
            <div
              className="h-full bg-error rounded-full"
              style={{ width: `${oldRiskPct}%` }}
            />
          </div>
          <span className="w-16 text-right font-mono font-bold text-error shrink-0">
            {oldRiskPct}% Risk
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-20 font-semibold text-success shrink-0">✅ New Code</span>
          <div className="flex-1 h-2 bg-success/15 rounded-full overflow-hidden">
            <div
              className="h-full bg-success rounded-full"
              style={{ width: `${newRiskPct}%` }}
            />
          </div>
          <span className="w-16 text-right font-mono font-bold text-success shrink-0">
            Bounded
          </span>
        </div>
      </div>
    </div>
  );
};
