import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXPLORER_PREVIEW_FILES,
  PIPELINE_STAGES,
  QUALITY_AXES,
  QUALITY_PRESETS,
  SANDBOX_SCENARIOS,
  SAFETY_COMPARISON_ROWS,
  clampAxisScore,
  computeEightAxisScore,
  filterSafetyComparisons,
} from './landingShowcaseEngine.ts';

test('8-axis weights sum cleanly to 1.0 and clampAxisScore bounds edge inputs', () => {
  const totalWeight = QUALITY_AXES.reduce((sum, axis) => sum + axis.weight, 0);
  assert.ok(Math.abs(totalWeight - 1) < 0.001);
  assert.equal(clampAxisScore(-25), 0);
  assert.equal(clampAxisScore(142.8), 100);
  assert.equal(clampAxisScore(Number.NaN), 0);
  assert.equal(clampAxisScore(84.6), 85);
});

test('computeEightAxisScore rewards clean PRs and caps score on critical security blockers', () => {
  const cleanPreset = QUALITY_PRESETS.find((p) => p.id === 'production-ready')!;
  const cleanResult = computeEightAxisScore(cleanPreset.values);
  assert.ok(cleanResult.compositeScore >= 90);
  assert.equal(cleanResult.grade, 'A');
  assert.equal(cleanResult.advisoryTone, 'safe');

  const secBlocker = QUALITY_PRESETS.find((p) => p.id === 'security-blocker')!;
  const secResult = computeEightAxisScore(secBlocker.values);
  assert.ok(secResult.compositeScore <= 59);
  assert.equal(secResult.grade, 'D');
  assert.equal(secResult.advisoryTone, 'blocker');
  assert.equal(secResult.weakestAxis.id, 'security');
});

test('sandbox scenarios, pipeline stages, and explorer files have valid line anchors and score gains', () => {
  assert.equal(SANDBOX_SCENARIOS.length, 3);
  for (const s of SANDBOX_SCENARIOS) {
    assert.ok(s.afterScore > s.beforeScore, `${s.id} should improve score after fix`);
    const lines = s.buggyCode.split('\n');
    assert.ok(s.issueLine >= 1 && s.issueLine <= lines.length, `${s.id} issueLine out of range`);
  }

  assert.equal(PIPELINE_STAGES.length, 4);
  assert.equal(EXPLORER_PREVIEW_FILES.length, 3);
  for (const file of EXPLORER_PREVIEW_FILES) {
    const lines = file.code.split('\n');
    assert.ok(file.findingLine >= 1 && file.findingLine <= lines.length);
  }
});

test('filterSafetyComparisons filters by category cleanly and returns all rows for "all"', () => {
  assert.equal(filterSafetyComparisons('all').length, SAFETY_COMPARISON_ROWS.length);
  const perms = filterSafetyComparisons('permissions');
  assert.ok(perms.length >= 2);
  assert.ok(perms.every((r) => r.category === 'permissions'));
  const limits = filterSafetyComparisons('limits');
  assert.ok(limits.length >= 2);
  assert.ok(limits.every((r) => r.category === 'limits'));
});
