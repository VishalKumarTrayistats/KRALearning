import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOTION_BUDGET,
  clampParallaxIntensity,
  computeLayeredParallax,
  computePointerParallax,
  computeStaggerDelay,
  formatAnimatedNumber,
  resolveActiveScrollSection,
  resolveSliderTone,
} from './motionHelpers.js';

test('motion budget keeps routine UI transitions snappy (<= 300ms)', () => {
  assert.ok(MOTION_BUDGET.pageEnterSec <= 0.3);
  assert.ok(MOTION_BUDGET.pageExitSec <= 0.2);
  assert.ok(MOTION_BUDGET.drawerEnterSec <= 0.3);
  assert.ok(MOTION_BUDGET.modalEnterSec <= 0.25);
});

test('clampParallaxIntensity bounds extreme values safely', () => {
  assert.equal(clampParallaxIntensity(12), 12);
  assert.equal(clampParallaxIntensity(100), 24);
  assert.equal(clampParallaxIntensity(-90), -24);
  assert.equal(clampParallaxIntensity(Number.NaN), 0);
});

test('computeStaggerDelay caps long lists so trailing cards appear quickly', () => {
  assert.equal(computeStaggerDelay(0), 0);
  assert.equal(computeStaggerDelay(2), 0.07);
  assert.equal(computeStaggerDelay(40), MOTION_BUDGET.cardMaxDelaySec);
});

test('computePointerParallax maps cursor positions smoothly within bounds', () => {
  assert.equal(computePointerParallax(0, 1000, 10), -10);
  assert.equal(computePointerParallax(500, 1000, 10), 0);
  assert.equal(computePointerParallax(1000, 1000, 10), 10);
  assert.equal(computePointerParallax(500, 0, 10), 0);
});

test('formatAnimatedNumber formats integers, decimals, prefixes, and suffixes cleanly', () => {
  assert.equal(formatAnimatedNumber(92.4), '92');
  assert.equal(formatAnimatedNumber(1245), '1,245');
  assert.equal(formatAnimatedNumber(88.46, { decimals: 1, suffix: '%' }), '88.5%');
  assert.equal(formatAnimatedNumber(42, { prefix: '#', suffix: ' PRs' }), '#42 PRs');
});

test('computeLayeredParallax scales depth layers cleanly and clamps extreme factors', () => {
  assert.deepEqual(computeLayeredParallax(10, -5, 0.6), { x: 6, y: -3 });
  assert.deepEqual(computeLayeredParallax(10, -5, -1.4), { x: -14, y: 7 });
  assert.deepEqual(computeLayeredParallax(10, 10, 5), { x: 20, y: 20 });
});

test('resolveSliderTone maps score thresholds to emerald, amber, and red', () => {
  assert.equal(resolveSliderTone(92).fillHex, '#059669');
  assert.equal(resolveSliderTone(72).fillHex, '#D97706');
  assert.equal(resolveSliderTone(35).fillHex, '#DC2626');
});

test('resolveActiveScrollSection resolves active band or null in hero', () => {
  const sections = [
    { id: 'sandbox', top: 420, bottom: 1100 },
    { id: 'pipeline', top: 1120, bottom: 1850 },
  ];
  assert.equal(resolveActiveScrollSection(sections, 220), null);
  assert.equal(
    resolveActiveScrollSection(
      [
        { id: 'sandbox', top: -100, bottom: 520 },
        { id: 'pipeline', top: 540, bottom: 1200 },
      ],
      220,
    ),
    'sandbox',
  );
  assert.equal(
    resolveActiveScrollSection(
      [
        { id: 'sandbox', top: -700, bottom: -50 },
        { id: 'pipeline', top: 120, bottom: 900 },
      ],
      220,
    ),
    'pipeline',
  );
});

