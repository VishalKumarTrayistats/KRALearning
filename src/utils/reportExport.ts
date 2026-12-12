import { resolveCodeComparison } from '../../shared/reviewAccuracy.ts';
import type { PullRequest, QualityCategoryScore, ReviewFinding } from '../../shared/types';

export function buildMarkdownAuditReport(
  pr: PullRequest,
  findings: ReviewFinding[],
  breakdown: QualityCategoryScore[],
): string {
  const openFindings = findings.filter((f) => f.status === 'open');
  const resolvedFindings = findings.filter((f) => f.status !== 'open');

  const lines: string[] = [
    `# Code Review Audit Report — ${pr.repoFullName} #${pr.prNumber}`,
    '',
    `- **Title:** ${pr.title}`,
    `- **Repository:** \`${pr.repoFullName}\``,
    `- **Branches:** \`${pr.sourceBranch}\` -> \`${pr.targetBranch}\``,
    `- **Author:** ${pr.authorName}`,
    `- **Quality Score:** **${pr.qualityScore} / 100**`,
    `- **Status / Outcome:** ${pr.reviewStatus} / ${pr.outcome}`,
    `- **Diff Size:** ${pr.filesChanged} file(s), +${pr.additions} / -${pr.deletions}`,
    `- **Generated At:** ${new Date().toISOString()}`,
    ...(pr.githubUrl ? [`- **GitHub URL:** ${pr.githubUrl}`] : []),
    '',
    '## Executive Summary',
    '',
    pr.summary || 'No executive summary available.',
    '',
    '## Quality Breakdown',
    '',
    '| Category | Score | Max |',
    '| --- | ---: | ---: |',
    ...breakdown.map((axis) => `| ${axis.label} | ${axis.score} | ${axis.maxScore} |`),
    '',
  ];

  if (pr.repoHealth) {
    lines.push(
      '## Repository Architecture & System Health',
      '',
      `- **Overall Health:** ${pr.repoHealth.overallGrade.replace('_', ' ')} | **Stack:** ${pr.repoHealth.stackProfile} | **Structure:** ${pr.repoHealth.folderPattern.replace('_', ' ')}`,
      `- **Files Scanned:** ${pr.repoHealth.totalFilesScanned} | **Entrypoints:** ${pr.repoHealth.entryPoints.length ? pr.repoHealth.entryPoints.join(', ') : 'none detected'}`,
      `- **Readiness:** README=${pr.repoHealth.hasReadme ? 'yes' : 'missing'}, Tests=${pr.repoHealth.hasTests ? 'yes' : 'missing'}, .env.example=${pr.repoHealth.hasEnvExample ? 'yes' : 'missing'}, CI=${pr.repoHealth.hasCiCd ? 'yes' : 'missing'}`,
      `- **Structural Signals:** ${pr.repoHealth.circularDependencies.length} circular dependency cycle(s), ${pr.repoHealth.layerViolations.length} layer violation(s), ${pr.repoHealth.godFiles.length} oversized module(s)`,
      '',
    );
  }

  if (pr.prioritizedRoadmap && pr.prioritizedRoadmap.length > 0) {
    lines.push('## Prioritized Remediation Roadmap (Veteran Rule)', '');
    pr.prioritizedRoadmap.forEach((item, idx) => {
      lines.push(
        `${idx + 1}. **[P${item.rank} · ${item.severity.toUpperCase()} · ${item.effort.replace('_', ' ')}]** ${item.title} (\`${item.filePath}:${item.lineNumber}\`) — ${item.rationale}`,
      );
    });
    lines.push('');
  }

  lines.push(`## Findings (${openFindings.length} open, ${resolvedFindings.length} resolved/dismissed)`, '');

  if (findings.length === 0) {
    lines.push('No issues detected across static checks and Gemini code audit.');
  } else {
    findings.forEach((f, idx) => {
      lines.push(
        `### ${idx + 1}. [${f.severity.toUpperCase()}] ${f.title}`,
        '',
        `- **Location:** \`${f.filePath}:${f.lineNumber}\``,
        `- **Category:** ${f.category} | **Source:** ${f.source} | **Status:** ${f.status} | **Confidence:** ${Math.round(f.confidence * 100)}%`,
        '',
        f.description,
      );
      if (f.evidence) {
        lines.push('', `**Evidence:** ${f.evidence}`);
      }
      if (f.impact) {
        lines.push('', `**Impact:** ${f.impact}`);
      }
      if (f.whyItMatters) {
        lines.push('', `**Why it matters:** ${f.whyItMatters}`);
      }
      if (f.verificationStep) {
        lines.push('', `**Verification:** ${f.verificationStep}`);
      }
      if (f.suggestedFixBefore || f.suggestedFixAfter) {
        lines.push('', '**Code Implementation Suggestion (Old Code vs. New Code):**');
        if (f.suggestedFixBefore) {
          lines.push('', '_Old Code:_', '```diff', `- ${f.suggestedFixBefore.replace(/\n/g, '\n- ')}`, '```');
        }
        if (f.suggestedFixAfter) {
          lines.push('', '_Suggested New Code:_', '```', f.suggestedFixAfter, '```');
        }
      }
      const comparison = resolveCodeComparison(f);
      lines.push(
        '',
        '**Real-World Production Scenario:**',
        `- **Old Code Problem in Production:** ${comparison.oldCodeScenario}`,
        `- **How Suggested New Code Solves It:** ${comparison.newCodeScenario}`,
        '',
        '**Old Code Trade-Offs (Merits & Demerits):**',
        ...comparison.oldCodeBenefits.map((b) => `- Merit (Benefit): ${b}`),
        ...comparison.oldCodeDemerits.map((d) => `- Demerit: ${d}`),
        '',
        '**Suggested New Code Trade-Offs (Merits & Demerits):**',
        ...comparison.newCodeBenefits.map((b) => `- Merit (Benefit): ${b}`),
        ...comparison.newCodeDemerits.map((d) => `- Demerit: ${d}`),
        '',
        '**Which Approach Is Best (Comparative Verdict):**',
        `- **Winning Approach:** ${comparison.bestApproachVerdict.headline} (\`${comparison.bestApproachVerdict.metricDelta}\`)`,
        `- **Engineering Rationale:** ${comparison.bestApproachVerdict.rationale}`,
        '',
        '**Engineering Concept to Learn:**',
        `- **Topic:** ${comparison.conceptToLearn.topic} (_${comparison.conceptToLearn.domain}_)`,
        `- **Core Principle:** ${comparison.conceptToLearn.principle}`,
        ...comparison.conceptToLearn.keyTakeaways.map((t) => `- **Takeaway:** ${t}`),
      );
      if (f.notes && f.notes.length > 0) {
        lines.push('', `**Reviewer Inline Code Notes (Line ${f.lineNumber}):**`);
        for (const note of f.notes) {
          lines.push(`- **${note.authorName}** (${note.createdAt}): ${note.content}`);
        }
      }
      lines.push('');
    });

    // Deduplicated Developer Concept-to-Learn Curriculum Summary
    const uniqueConcepts = new Map<string, ReturnType<typeof resolveCodeComparison>['conceptToLearn']>();
    for (const f of findings) {
      const cmp = resolveCodeComparison(f);
      if (!uniqueConcepts.has(cmp.conceptToLearn.topic)) {
        uniqueConcepts.set(cmp.conceptToLearn.topic, cmp.conceptToLearn);
      }
    }
    if (uniqueConcepts.size > 0) {
      lines.push('## Engineering Concepts to Learn (Developer Curriculum)', '');
      Array.from(uniqueConcepts.values()).forEach((concept, idx) => {
        lines.push(
          `${idx + 1}. **${concept.topic}** (_${concept.domain}_)`,
          `   - **Principle:** ${concept.principle}`,
          ...concept.keyTakeaways.map((t) => `   - **Takeaway:** ${t}`),
          '',
        );
      });
    }
  }

  if (pr.checks.length > 0) {
    lines.push('## Automated Checks', '');
    lines.push('| Check | Tool | Status | Issues |');
    lines.push('| --- | --- | --- | ---: |');
    for (const chk of pr.checks) {
      lines.push(`| ${chk.name} | ${chk.tool} | ${chk.status} | ${chk.issuesCount} |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadMarkdownReport(
  pr: PullRequest,
  findings: ReviewFinding[],
  breakdown: QualityCategoryScore[],
): void {
  const md = buildMarkdownAuditReport(pr, findings, breakdown);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeRepo = (pr.repoName || 'review').replace(/[^a-zA-Z0-9_-]/g, '-');
  const a = document.createElement('a');
  a.href = url;
  a.download = `audit-${safeRepo}-pr-${pr.prNumber}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printAuditReport(): void {
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print();
  }
}
