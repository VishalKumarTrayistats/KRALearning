import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  attributeFindingsToBrainRules,
  DEFAULT_BRAIN_RULES,
  DEFAULT_BRAIN_TECHNOLOGIES,
  detectTechnologiesForFiles,
  selectAndCompileBrainPrompt,
  synthesizePostScanBrainInsights,
} from './brainEngine.js';

describe('Technology Brain Engine (Routing, Prompt Compilation, Attribution & Post-Scan Tips)', () => {
  it('seeds the 4 required core technologies with structured priority rules and code examples', () => {
    const names = DEFAULT_BRAIN_TECHNOLOGIES.map((t) => t.name);
    assert.deepEqual(names, ['JavaScript', 'SQL', 'Node.js', 'React.js']);
    for (const tech of DEFAULT_BRAIN_TECHNOLOGIES) {
      const rules = DEFAULT_BRAIN_RULES.filter((r) => r.technologyId === tech.id);
      assert.ok(rules.length >= 3, `Expected at least 3 starter rules for ${tech.name}`);
      for (const rule of rules) {
        assert.ok(rule.badExample && rule.goodExample, `Rule ${rule.title} should include bad/good examples`);
      }
    }
  });

  it('routes a SQL DAO file to SQL and Node.js Brains while skipping React.js', () => {
    const files = [
      {
        path: 'src/dao/orderDao.ts',
        content: `
          export async function getOrderByCustomer(pool: any, customerId: string) {
            const res = await pool.request().query("SELECT * FROM Orders WHERE customerId = '" + customerId + "'");
            return res.recordset;
          }
        `,
      },
    ];

    const detected = detectTechnologiesForFiles({
      files,
      technologies: DEFAULT_BRAIN_TECHNOLOGIES,
      rules: DEFAULT_BRAIN_RULES,
    });
    const ids = detected.map((d) => d.id);
    assert.ok(ids.includes('tech-sql'), 'SQL Brain must activate for a DAO file with SELECT/pool.request');
    assert.ok(!ids.includes('tech-reactjs'), 'React.js Brain must NOT activate for a backend SQL DAO');

    const compiled = selectAndCompileBrainPrompt({
      files,
      brain: { technologies: DEFAULT_BRAIN_TECHNOLOGIES, rules: DEFAULT_BRAIN_RULES },
    });
    assert.match(compiled.promptBlock, /SQL Brain/);
    assert.match(compiled.promptBlock, /Enforce Parameterized Queries in DAOs/);
    assert.ok(!compiled.promptBlock.includes('React.js Brain'));
    assert.ok(compiled.appliedRules.some((r) => r.technologyId === 'tech-sql'));
  });

  it('routes a React TSX component to React.js and JavaScript Brains while skipping SQL', () => {
    const files = [
      {
        path: 'src/components/OrdersTable.tsx',
        content: `
          import React, { useEffect, useState } from 'react';
          export function OrdersTable({ orders, customers }: any) {
            const [selected, setSelected] = useState(null);
            useEffect(() => { fetch('/api/orders'); }, []);
            return <div className="p-4">{orders.map((o: any) => customers.find((c: any) => c.id === o.id)?.name)}</div>;
          }
        `,
      },
    ];

    const compiled = selectAndCompileBrainPrompt({
      files,
      brain: { technologies: DEFAULT_BRAIN_TECHNOLOGIES, rules: DEFAULT_BRAIN_RULES },
    });
    const ids = compiled.detectedTechnologies.map((d) => d.id);
    assert.ok(ids.includes('tech-reactjs'));
    assert.ok(ids.includes('tech-javascript'));
    assert.ok(!ids.includes('tech-sql'));
    assert.match(compiled.promptBlock, /React\.js Brain/);
  });

  it('supports custom user-added technologies and updates ruleset hash when instructions change', () => {
    const customTech = {
      id: 'tech-rabbitmq',
      slug: 'rabbitmq',
      name: 'RabbitMQ',
      filePatterns: ['*consumer*', '*worker*'],
      detectionKeywords: ['channel.consume', 'channel.nack', 'amqplib'],
      enabled: true,
    };
    const customRule = {
      id: 'br-rmq-prefetch',
      technologyId: 'tech-rabbitmq',
      title: 'Always Configure channel.prefetch Before Consuming',
      instruction: 'Call channel.prefetch(10) before channel.consume() and route failures to DLQ.',
      priority: 'must_enforce',
      targetLayers: ['Worker'],
      enabled: true,
    };

    const files = [
      {
        path: 'src/workers/orderConsumer.ts',
        content: 'import amqp from "amqplib"; await channel.consume("orders", handleMsg);',
      },
    ];

    const first = selectAndCompileBrainPrompt({
      files,
      brain: {
        technologies: [...DEFAULT_BRAIN_TECHNOLOGIES, customTech],
        rules: [...DEFAULT_BRAIN_RULES, customRule],
      },
    });
    assert.ok(first.detectedTechnologies.some((d) => d.id === 'tech-rabbitmq'));
    assert.ok(first.appliedRules.some((r) => r.ruleId === 'br-rmq-prefetch'));

    const updated = selectAndCompileBrainPrompt({
      files,
      brain: {
        technologies: [...DEFAULT_BRAIN_TECHNOLOGIES, customTech],
        rules: [
          ...DEFAULT_BRAIN_RULES,
          { ...customRule, instruction: 'Call channel.prefetch(25) and never requeue poison pills.' },
        ],
      },
    });
    assert.notEqual(first.brainSignature, updated.brainSignature);
  });

  it('attributes matched findings to Brain rules and synthesizes deduplicated post-scan enhancement tips', () => {
    const files = [
      {
        path: 'src/dao/billingDao.ts',
        content: `
          export async function chargeAndUpdate(pool: any, id: string) {
            await pool.request().query("INSERT INTO Charges VALUES ('" + id + "')");
            await pool.request().query("UPDATE Accounts SET balance = balance - 10 WHERE id = '" + id + "'");
          }
        `,
      },
    ];

    const compiled = selectAndCompileBrainPrompt({
      files,
      brain: { technologies: DEFAULT_BRAIN_TECHNOLOGIES, rules: DEFAULT_BRAIN_RULES },
    });

    const rawFindings = [
      {
        id: 'f-1',
        prId: 'pr-1',
        prNumber: 1,
        repoId: 'repo-1',
        repoName: 'acme/billing',
        severity: 'critical',
        category: 'security',
        title: 'SQL Injection via unparameterized query in billingDao.ts',
        description: 'Violates SQL Brain rule Enforce Parameterized Queries in DAOs by concatenating id directly.',
        whyItMatters: 'Allows arbitrary SQL execution.',
        filePath: 'src/dao/billingDao.ts',
        lineNumber: 3,
        source: 'gemini',
        confidence: 0.96,
        status: 'open',
        isActionable: true,
        detectedAt: '2026-12-14T00:00:00.000Z',
      },
      {
        id: 'f-2',
        prId: 'pr-1',
        prNumber: 1,
        repoId: 'repo-1',
        repoName: 'acme/billing',
        severity: 'high',
        category: 'reliability',
        title: 'Missing SQL transaction rollback across multi-step charge and balance update',
        description: 'INSERT and UPDATE run without an explicit transaction commit/rollback boundary.',
        whyItMatters: 'Partial failures corrupt account balances.',
        filePath: 'src/dao/billingDao.ts',
        lineNumber: 4,
        source: 'gemini',
        confidence: 0.9,
        status: 'open',
        isActionable: true,
        detectedAt: '2026-12-14T00:00:00.000Z',
      },
    ];

    const attributed = attributeFindingsToBrainRules({
      findings: rawFindings,
      appliedRules: compiled.appliedRules,
      allRules: DEFAULT_BRAIN_RULES,
    });
    assert.equal(attributed[0].brainAttribution?.technologyId, 'tech-sql');
    assert.equal(attributed[0].brainAttribution?.ruleId, 'br-sql-parameterized-dao');

    const insights = synthesizePostScanBrainInsights({
      repoFullName: 'acme/billing',
      scanLabel: 'Branch main scan',
      files,
      findings: attributed,
      brain: { technologies: DEFAULT_BRAIN_TECHNOLOGIES, rules: DEFAULT_BRAIN_RULES },
      detectedTechnologies: compiled.detectedTechnologies,
      appliedRules: compiled.appliedRules,
      promptTokensBudgeted: compiled.promptTokensBudgeted,
      routingSummary: compiled.routingSummary,
    });

    assert.ok(insights.technologyOptimizations.some((o) => o.technologyId === 'tech-sql'));
    assert.ok(insights.enhancementTips.length >= 1, 'Should suggest at least one SQL Brain enhancement tip');
    assert.ok(
      insights.enhancementTips.every((t) => t.title !== 'Enforce Parameterized Queries in DAOs'),
      'Should not duplicate already taught rules',
    );
  });
});
