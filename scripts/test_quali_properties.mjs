#!/usr/bin/env node
/**
 * Zero-dependency seeded property-based test suite for planners-quali-box.
 *
 * Covers Invariant Classes 6–11 (ADR-0019 / Ticket #06, Wave 1 Q-02 & Q-03):
 *   6. Verbatim quote traceability & polarity-inversion immunity (ordered ellipsis, negation rejection,
 *      non-whitelisted bracket rejection, whitelisted redaction + verbatim bracket alignment)
 *   7. Single-pass `assembleReport` injection immunity ({{WATERMARK}}, {{REPORT_CONTENT}}, {{FOO}}, $$, $&)
 *   8. CSV/delimited parser round-trip invariance (\n, \r\n, \r, quotes, commas, Chinese text, duplicate-header & unclosed-quote rejection)
 *   9. Deterministic dual-format .md + .html byte/SHA-256 single-source equality + tamper rejection
 *  10. Calendar-date stripping vs 4-digit ratio preservation & bound-vs-unbound metric gate calibration
 *  11. Cluster-Audited Coding `corpus prepack` -> `corpus expand` 100% lossless row-expansion invariant
 *      (exact row count, record_id set/order, immutable origin columns, upstream attribute preservation & failure blocking)
 *  12. `ingest --from-quanti-analysis` + `--where` slicing invariants (Wave 2 #01):
 *      exact matched + excluded === total parity, automatic `partial` iff matched < total,
 *      exact `record_id` subset/order preservation, full `raw_meta` column retention,
 *      `exploratory_upstream_segment` exactness, and 0-match fast-fail with zero disk pollution
 *
 * Replay any failing seed deterministically via:
 *   PROP_SEED=<int> node --test scripts/test_quali_properties.mjs
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runQualiCli } from './quali.mjs';
import { collectBoundMetricIds, scanUnregisteredNumbers } from './lib/check-core.mjs';
import { CliExit } from './lib/cli-args.mjs';
import { invokeFactCheck } from './lib/fact-check-client.mjs';
import { parseDelimited } from './lib/ingest-core.mjs';
import { assembleReport, CANONICAL_WATERMARK, validateReportHtml } from './lib/report-assembly.mjs';
import { APPROVED_REDACTION_LABELS, stripCalendarDates, validateEvidenceAgainstCorpus } from './validation-core.mjs';
import { assertProperty, assertPropertyAsync, checkProperty, gen } from '../evals/prop-engine.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function runQuali(argv) {
  try {
    const res = await runQualiCli(argv);
    return {
      status: res?.code ?? 0,
      stdout: res?.stdout !== undefined && res?.stdout !== null && res.stdout !== '' ? `${res.stdout}\n` : '',
      stderr: res?.stderr !== undefined && res?.stderr !== null && res.stderr !== '' ? `${res.stderr}\n` : '',
    };
  } catch (err) {
    if (err instanceof CliExit) {
      return {
        status: err.code,
        stdout: err.stdout ? `${err.stdout}\n` : '',
        stderr: err.stderr ? `${err.stderr}\n` : '',
      };
    }
    throw err;
  }
}

function encodeDelimitedCell(raw, delim) {
  const s = String(raw);
  if (s.includes(delim) || s.includes('\n') || s.includes('\r') || s.startsWith('"')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

test('Prop Engine: deterministic PROP_SEED replay and minimal counterexample shrinking', () => {
  const r1 = checkProperty(gen.int(0, 500), (x) => x < 11, { seed: 31415, runs: 60, ignoreEnv: true });
  const r2 = checkProperty(gen.int(0, 500), (x) => x < 11, { seed: 31415, runs: 60, ignoreEnv: true });
  assert.equal(r1.ok, false);
  assert.equal(r1.counterexample, 11);
  assert.equal(r1.counterexample, r2.counterexample);
  assert.match(r1.failureMessage, /PROP_SEED=31415/);
});

test('Class 6: verbatim quote traceability & polarity-inversion / bracket-fabrication immunity', () => {
  const POSITIVE_CLAUSES = [
    '这款产品核心质量非常扎实',
    '通勤续航表现一直稳定耐用',
    '门店服务响应迅速体验顺畅',
    '屏幕观感细腻色彩准确舒适',
    '包装细节工整物流送达及时',
    '佩戴轻巧贴合久戴耳朵轻松',
  ];
  const MIDDLE_SPANS = ['张小明', '朝阳门店', '13800138000', '某旗舰店', '老王'];
  const TAIL_CLAUSES = [
    '整体非常满意愿意继续回购',
    '日常使用顺手会推荐给朋友',
    '售后跟进认真沟通效率很高',
    '细节做工超出预期值得入手',
  ];
  const NEGATIONS = ['不', '没', '非', '无', '别'];
  const NATIVE_BRACKETS = ['[微笑]', '[doge]', '【官方】', '[点赞]'];
  const APPROVED_LIST = [...APPROVED_REDACTION_LABELS];

  const quoteCaseGen = gen.record({
    head: gen.constantFrom(...POSITIVE_CLAUSES),
    middle: gen.constantFrom(...MIDDLE_SPANS),
    tail: gen.constantFrom(...TAIL_CLAUSES),
    nativeBracket: gen.constantFrom(...NATIVE_BRACKETS),
    negation: gen.constantFrom(...NEGATIONS),
    ellipsis: gen.constantFrom('...', '……'),
    redactionLabel: gen.constantFrom(...APPROVED_LIST),
    fabricatedGloss: gen.string({ minLength: 2, maxLength: 10, alphabet: '编造补充解释结论观点abcxyz' }),
  });

  const makeCheck = (sourceText, quoteText, extra = {}) => validateEvidenceAgainstCorpus(
    {
      entries: [{
        evidence_id: 'ev-p',
        record_id: 'ds__r1',
        source_id: 'ds',
        dataset_id: 'ds',
        locator: 'r1',
        actor_identity: '受访者甲',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E01',
        text: quoteText,
        context: '测试语境',
        ...extra,
      }],
    },
    [{ record_id: 'ds__r1', source_id: 'ds', dataset_id: 'ds', locator: 'r1', text: sourceText }],
  );

  assertProperty(quoteCaseGen, (tc) => {
    const sourceText = `${tc.head}，联系${tc.middle}确认后，${tc.tail}${tc.nativeBracket}`;

    // 6a. Ordered ellipsis cut passes
    const orderedOk = makeCheck(sourceText, `${tc.head}${tc.ellipsis}${tc.tail}`);
    assert.deepEqual(orderedOk.errors, [], `ordered verbatim ellipsis must pass: ${JSON.stringify(orderedOk.errors)}`);

    // 6b. Reversed ellipsis order NEVER passes
    const reversedBad = makeCheck(sourceText, `${tc.tail}${tc.ellipsis}${tc.head}`);
    assert.ok(
      reversedBad.errors.some((e) => e.code === 'quote_not_traceable'),
      `reversed order ellipsis MUST fail: ${JSON.stringify(reversedBad.errors)}`,
    );

    // 6c. Polarity-inversion single-char negation prefix NEVER passes (since source has none of NEGATIONS)
    if (!sourceText.includes(tc.negation)) {
      const inverted = makeCheck(sourceText, `${tc.negation}${tc.ellipsis}${tc.head}`);
      assert.ok(
        inverted.errors.some((e) => e.code === 'quote_not_traceable'),
        `single-char negation "${tc.negation}${tc.ellipsis}..." MUST fail polarity check`,
      );
    }

    // 6d. Non-whitelisted [...] fabrication/gloss NEVER passes
    if (!APPROVED_REDACTION_LABELS.has(tc.fabricatedGloss) && tc.fabricatedGloss.toUpperCase() !== 'REDACTED') {
      const gloss = makeCheck(sourceText, `[${tc.fabricatedGloss}]${tc.head}`, { redaction_note: '试图夹带补注' });
      assert.ok(
        gloss.errors.some((e) => e.code === 'unapproved_redaction_token' || e.code === 'quote_not_traceable'),
        `non-whitelisted bracket [${tc.fabricatedGloss}] MUST fail, got ${JSON.stringify(gloss.errors)}`,
      );
    }

    // 6e. Whitelisted redaction passes iff flanking context aligns AND redaction_note is provided
    const redactedText = `${tc.head}，联系[${tc.redactionLabel}]确认后，${tc.tail}`;
    const redOk = makeCheck(sourceText, redactedText, { redaction_note: '隐去个人/门店信息' });
    assert.deepEqual(redOk.errors, [], `valid whitelisted redaction must pass: ${JSON.stringify(redOk.errors)}`);

    const redNoNote = makeCheck(sourceText, redactedText);
    assert.ok(
      redNoNote.errors.some((e) => e.code === 'redaction_note_required'),
      `whitelisted redaction without redaction_note MUST fail, got ${JSON.stringify(redNoNote.errors)}`,
    );

    const redBadFlank = makeCheck(sourceText, `${tc.head}，联系[${tc.redactionLabel}]胡乱改写尾句`, { redaction_note: '脱敏' });
    assert.ok(
      redBadFlank.errors.some((e) => e.code === 'quote_not_traceable'),
      'whitelisted redaction with altered flanking context MUST fail',
    );

    // 6f. Verbatim native bracket in source passes literally WITHOUT redaction_note
    const nativeOk = makeCheck(sourceText, `${tc.tail}${tc.nativeBracket}`);
    assert.deepEqual(nativeOk.errors, [], `verbatim native bracket ${tc.nativeBracket} must pass without redaction_note`);
  }, { name: 'quali_verbatim_polarity_brackets', runs: 60 });
});

test('Class 7: single-pass assembleReport injection immunity ({{WATERMARK}}, {{REPORT_CONTENT}}, {{FOO}}, $$, $&)', () => {
  const TOKENS = [
    '{{WATERMARK}}',
    '{{REPORT_CONTENT}}',
    '{{REPORT_STYLE}}',
    '{{FOO}}',
    '{{BAR_42}}',
    '$$',
    '$&',
    "$'",
    '$`',
    '$1',
    '普通中文评论',
    '15% 增长',
  ];
  const payloadGen = gen.record({
    parts: gen.array(gen.constantFrom(...TOKENS), { minLength: 1, maxLength: 8 }),
    titleParts: gen.array(gen.constantFrom(...TOKENS), { minLength: 1, maxLength: 4 }),
    extraUnboundSlot: gen.string({ minLength: 3, maxLength: 8, alphabet: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_' }),
  });

  const frameHtml = '<!doctype html><html><head><title>{{TITLE}}</title><style>@media print{} {{REPORT_STYLE}}</style></head><body><main>{{REPORT_CONTENT}}</main><footer>{{WATERMARK}}</footer></body></html>';

  assertProperty(payloadGen, ({ parts, titleParts, extraUnboundSlot }) => {
    const userContent = `<article><p>${parts.join(' | ')}</p></article>`;
    const userTitle = titleParts.join(' ');
    const res = assembleReport({
      frameHtml,
      styleCss: 'body{margin:0}',
      contentHtml: userContent,
      placeholders: { TITLE: userTitle },
    });

    assert.equal(res.valid, true, `assembleReport should succeed cleanly: ${JSON.stringify(res)}`);
    assert.ok(res.html.includes(`<main>${userContent}</main>`), 'user content must survive verbatim without double-substitution or $$-mangling');
    assert.ok(res.html.includes(`<title>${userTitle}</title>`), 'placeholder value must survive verbatim without re-substitution');
    assert.ok(res.html.includes(`<footer>${CANONICAL_WATERMARK}</footer>`), 'frame watermark slot must resolve canonically');

    // Count legitimate user placeholder occurrences and confirm validateReportHtml passes with exact allowedPlaceholderCounts
    const allowed = new Map();
    for (const m of `${userContent} ${userTitle}`.matchAll(/\{\{[A-Z0-9_]+\}\}/g)) {
      allowed.set(m[0], (allowed.get(m[0]) ?? 0) + 1);
    }
    const valRes = validateReportHtml(res.html, { allowedPlaceholderCounts: allowed });
    assert.equal(valRes.valid, true, `validateReportHtml failed: ${JSON.stringify(valRes.errors)}`);

    // Genuine unresolved frame slot MUST still be blocked
    const slotKey = `UNBOUND_${extraUnboundSlot}`;
    const badRes = assembleReport({
      frameHtml: `${frameHtml}<section>{{${slotKey}}}</section>`,
      contentHtml: userContent,
      placeholders: { TITLE: userTitle },
    });
    assert.equal(badRes.valid, false);
    assert.equal(badRes.error, 'unresolved_placeholders');
    assert.ok(badRes.unresolved.includes(`{{${slotKey}}}`));
  }, { name: 'quali_assemble_single_pass', runs: 60 });
});

test('Class 8: CSV/delimited parser round-trip invariance (LF/CRLF/CR, quotes, commas, Chinese text, duplicate-header & unclosed-quote rejection)', () => {
  const headerGen = gen.uniqueArray(
    gen.string({ minLength: 1, maxLength: 8, alphabet: 'abcdef字段标题名称0123' }),
    { minLength: 2, maxLength: 5 },
  );
  const cellGen = gen.oneOf(
    gen.string({ minLength: 0, maxLength: 14, alphabet: 'abc123用户评论体验质量, \t' }),
    gen.constantFrom('15" 屏幕很好', '含"双引号"文本', '第一行\n第二行', '含,逗号,与"引号"', '普通中文'),
  );
  const tableGen = headerGen.flatMap((headers) => gen.record({
    headers: gen.constant(headers),
    rows: gen.array(
      gen.array(cellGen, { minLength: headers.length, maxLength: headers.length }).filter((r) => r.some((v) => v !== '')),
      { minLength: 1, maxLength: 8 },
    ),
    eol: gen.constantFrom('\n', '\r\n', '\r'),
    delim: gen.constantFrom(',', '\t'),
    bom: gen.bool(),
  }));

  assertProperty(tableGen, ({ headers, rows, eol, delim, bom }) => {
    const headerLine = headers.map((h) => encodeDelimitedCell(h, delim)).join(delim);
    const bodyLines = rows.map((r) => r.map((c) => encodeDelimitedCell(c, delim)).join(delim));
    const serialized = `${bom ? '\uFEFF' : ''}${[headerLine, ...bodyLines].join(eol)}${eol}`;

    const parsed = parseDelimited(serialized, delim);
    assert.equal(parsed.records.length, rows.length, `row count mismatch for eol=${JSON.stringify(eol)}`);
    for (let r = 0; r < rows.length; r += 1) {
      for (let c = 0; c < headers.length; c += 1) {
        assert.equal(
          parsed.records[r][headers[c]],
          rows[r][c],
          `cell mismatch at row=${r}, col=${headers[c]}`,
        );
      }
    }
  }, { name: 'quali_csv_roundtrip', runs: 60 });

  // Duplicate headers MUST always fail loudly
  const dupGen = gen.record({
    dupName: gen.string({ minLength: 1, maxLength: 6, alphabet: 'abc字段名' }),
    other: gen.string({ minLength: 1, maxLength: 6, alphabet: 'xyz其他列' }),
    eol: gen.constantFrom('\n', '\r\n', '\r'),
  });
  assertProperty(dupGen, ({ dupName, other, eol }) => {
    const csv = `${dupName},${other},${dupName}${eol}1,2,3${eol}`;
    assert.throws(
      () => parseDelimited(csv, ','),
      (err) => err instanceof CliExit && err.code === 1 && /重名表头/.test(err.stderr || err.message),
    );
  }, { name: 'quali_csv_duplicate_header_reject', runs: 30 });

  // Unclosed quotes MUST always fail loudly
  const unclosedGen = gen.record({
    body: gen.string({ minLength: 1, maxLength: 12, alphabet: 'abc测试内容123,' }),
    eol: gen.constantFrom('\n', '\r\n', '\r'),
  });
  assertProperty(unclosedGen, ({ body, eol }) => {
    const csv = `a,b${eol}1,"${body}${eol}2,ok${eol}`;
    assert.throws(
      () => parseDelimited(csv, ','),
      (err) => err instanceof CliExit && err.code === 1 && /未闭合引号/.test(err.stderr || err.message),
    );
  }, { name: 'quali_csv_unclosed_quote_reject', runs: 30 });
});

test('Class 9: deterministic dual-format .md + .html byte/SHA-256 single-source equality + tamper rejection', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-prop-c9-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const runCaseGen = gen.record({
    topic: gen.constantFrom('续航体验', '售后响应', '音质细节', '佩戴舒适'),
    userA: gen.constantFrom('用户甲', '林先生', '陈女士'),
    userB: gen.constantFrom('用户乙', '周先生', '吴女士'),
    tamperTarget: gen.constantFrom('html_headline', 'html_quote', 'md_headline', 'md_quote'),
  });

  let iter = 0;
  await assertPropertyAsync(runCaseGen, async ({ topic, userA, userB, tamperTarget }) => {
    iter += 1;
    const baseDir = path.join(tmp, `case-${iter}`);
    const runDir = path.join(baseDir, 'run');
    const out2Dir = path.join(baseDir, 'render-copy');
    fs.mkdirSync(runDir, { recursive: true });
    fs.mkdirSync(out2Dir, { recursive: true });

    const q1 = `${topic}表现整体非常扎实稳定，日常高频使用很放心`;
    const q2 = `${topic}比上一代提升明显，细节做工顺手实用`;
    const q3 = `偶发情况下${topic}存在波动，需要官方进一步优化`;

    const csvPath = path.join(baseDir, 'corpus.csv');
    fs.writeFileSync(csvPath, [
      'id,author,role,text,context',
      `r1,${userA},consumer_spontaneous,${q1},帖子甲`,
      `r2,${userB},consumer_spontaneous,${q2},帖子乙`,
      `r3,用户丙,counter_signal,${q3},帖子丙`,
    ].join('\n'), 'utf8');

    const cfgPath = path.join(baseDir, 'corpus-config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      datasets: [{
        dataset_id: 'ds1',
        source_id: 'ds1',
        path: csvPath,
        format: 'csv',
        provenance: 'source',
        coverage: 'full',
        role: '原始用户评论',
        text_field: 'text',
        actor_field: 'author',
        locator_fields: ['id'],
        context_field: 'context',
        evidence_role_field: 'role',
      }],
    }, null, 2), 'utf8');

    assert.equal((await runQuali(['ingest', cfgPath, runDir])).status, 0);

    fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify({
      schema_version: '2.0',
      entries: [
        { evidence_id: 'ev-1', record_id: 'ds1__r1', source_id: 'ds1', dataset_id: 'ds1', locator: 'r1', actor_identity: userA, identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E01', text: q1, context: '帖子甲' },
        { evidence_id: 'ev-2', record_id: 'ds1__r2', source_id: 'ds1', dataset_id: 'ds1', locator: 'r2', actor_identity: userB, identity_status: 'inferred', evidence_role: 'experience_detail', handle: 'E02', text: q2, context: '帖子乙' },
        { evidence_id: 'ev-3', record_id: 'ds1__r3', source_id: 'ds1', dataset_id: 'ds1', locator: 'r3', actor_identity: '用户丙', identity_status: 'inferred', evidence_role: 'counter_signal', handle: 'E03', text: q3, context: '帖子丙' },
      ],
    }, null, 2), 'utf8');

    fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
      schema_version: '2.0',
      claims: [{
        claim_id: 'C1',
        claim: `${topic}口碑整体正向但存在偶发波动边界`,
        support_ids: ['ev-1', 'ev-2'],
        counter_ids: ['ev-3'],
        confidence: '中',
        confidence_reason: '两位独立发言者支撑并纳入一条边界反证',
        boundary: '仅限当前评论样本',
        status: 'approved',
      }],
    }, null, 2), 'utf8');

    const headline = `${topic}正向评价占优但需收敛偶发波动`;
    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify({
      schema_version: '2.0',
      method: 'inductive-thematic',
      meta: {
        title: `${topic}定性诊断报告`,
        subtitle: '属性测试样本验证',
        method_name: '通用归纳主题分析',
        report_type: '定性分析报告',
        data_scope: '原始用户评论',
        date_range: '2026-01',
        sample_size: '有效评论 3 条',
        analysis_date: '2026-12-09',
      },
      executive: {
        headline,
        summary: `围绕${topic}形成正向体验与偶发波动的边界判断。`,
        key_conclusions: [`${topic}整体表现稳定，偶发波动构成改进切入点。`],
        recommendations: [`针对${topic}偶发波动开展专项复现与优化。`],
        overall_confidence: '中',
        decision_boundary: '仅覆盖当前评论样本，不外推全量用户。',
        confirmation_scope: '已在方案确认（Plan Sign-off）环节锁定通用归纳主题分析。',
      },
      data_sources: [{
        source_id: 'ds1',
        label: '原始用户评论',
        provenance: 'source',
        coverage: 'full',
        record_count: 3,
        evidence_role: 'consumer_spontaneous',
      }],
      sample_ledger: ['有效逻辑记录 3 条，全部保留原音溯源。'],
      field_and_role_ledger: ['actor_identity、identity_status 与 evidence_role 已分离登记。'],
      method_visual: {
        headline: `${topic}核心主题结构`,
        diagnostic_level: 'full_thematic',
        codebook_summary: `归纳${topic}正向支撑与波动反证。`,
        themes: [{
          theme_id: 'T1',
          name: topic,
          definition: `用户围绕${topic}的实际体验评价`,
          tension: '整体稳定好评与偶发波动反馈并存',
          counter_note: '包含偶发波动反证边界',
          evidence_ids: ['ev-1', 'ev-2', 'ev-3'],
          claim_ids: ['C1'],
        }],
      },
      claim_refs: ['C1'],
      appendix: {
        sampling: ['全量读取 3 条原始评论。'],
        parameters: ['单源编译产出一致 MD 与 HTML。'],
        limitations: ['样本量小，仅作定性信号参考。'],
        next_steps: ['扩大样本验证波动发生率。'],
      },
    }, null, 2), 'utf8');

    // Compile twice into distinct outputs -> byte-for-byte & SHA-256 identical
    const r1 = await runQuali(['render', runDir]);
    assert.equal(r1.status, 0, `render #1 failed: ${r1.stderr}`);
    const md2 = path.join(out2Dir, 'report.md');
    const html2 = path.join(out2Dir, 'report.html');
    const r2 = await runQuali(['render', runDir, '--out-md', md2, '--out-html', html2]);
    assert.equal(r2.status, 0, `render #2 failed: ${r2.stderr}`);

    const mdPath = path.join(runDir, 'report.md');
    const htmlPath = path.join(runDir, 'report.html');
    const mdBytes1 = fs.readFileSync(mdPath, 'utf8');
    const htmlBytes1 = fs.readFileSync(htmlPath, 'utf8');
    assert.equal(sha256(mdBytes1), sha256(fs.readFileSync(md2, 'utf8')), 'report.md compile must be byte-deterministic');
    assert.equal(sha256(htmlBytes1), sha256(fs.readFileSync(html2, 'utf8')), 'report.html compile must be byte-deterministic');

    // Untampered run passes quali check
    const chkOk = await runQuali(['check', runDir]);
    assert.equal(chkOk.status, 0, `untampered quali check failed: ${chkOk.stdout}\n${chkOk.stderr}`);

    // Tamper either HTML or MD -> quali check MUST reject
    if (tamperTarget === 'html_headline') {
      fs.writeFileSync(htmlPath, htmlBytes1.replace(headline, `${headline}（手工热改）`), 'utf8');
    } else if (tamperTarget === 'html_quote') {
      fs.writeFileSync(htmlPath, htmlBytes1.replace(q1, `${q1}！`), 'utf8');
    } else if (tamperTarget === 'md_headline') {
      fs.writeFileSync(mdPath, mdBytes1.replace(headline, `${headline}（手工热改）`), 'utf8');
    } else {
      fs.writeFileSync(mdPath, mdBytes1.replace(q1, `${q1}！`), 'utf8');
    }

    const chkBad = await runQuali(['check', runDir]);
    assert.notEqual(chkBad.status, 0, `tampering ${tamperTarget} MUST be caught by quali check`);
  }, { name: 'quali_dual_format_deterministic_tamper', runs: 10 });
});

test('Class 10: calendar-date regex spares all 4-digit ratios while stripping valid dates, and metric gate scopes forward checks to bound metrics only', async (t) => {
  const pad2 = (n) => String(n).padStart(2, '0');
  const formatWithComma = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  // 10a. Seeded 60-run property: 4-digit numerator ratios (including 19xx/20xx numerators & 01..12-prefixed denominators)
  // are NEVER eaten by stripCalendarDates, while valid calendar dates ARE stripped cleanly.
  const dateRatioGen = gen.record({
    year: gen.int(1990, 2035),
    month: gen.int(1, 12),
    day: gen.int(1, 28),
    dateFmt: gen.constantFrom('iso-ymd', 'slash-ymd', 'dot-ymd', 'iso-ym', 'slash-ym', 'dot-ym', 'zh-ymd', 'zh-ym', 'zh-y', 'slash-range'),
    numMode: gen.constantFrom('standard4', 'yearlike4', 'fourDigitSample'),
    numOffset: gen.int(0, 899),
    denomKind: gen.constantFrom('normal', 'monthPrefix4', 'monthPrefix5'),
    denomPad: gen.int(10, 999),
    useCommas: gen.bool(),
    quantifier: gen.constantFrom('', ' 条', '条', ' 人', '份'),
  });

  assertProperty(dateRatioGen, (tc) => {
    const mm = pad2(tc.month);
    const dd = pad2(tc.day);
    let dateText;
    if (tc.dateFmt === 'iso-ymd') dateText = `${tc.year}-${mm}-${dd}`;
    else if (tc.dateFmt === 'slash-ymd') dateText = `${tc.year}/${mm}/${dd}`;
    else if (tc.dateFmt === 'dot-ymd') dateText = `${tc.year}.${mm}.${dd}`;
    else if (tc.dateFmt === 'iso-ym') dateText = `${tc.year}-${mm}`;
    else if (tc.dateFmt === 'slash-ym') dateText = `${tc.year}/${mm}`;
    else if (tc.dateFmt === 'dot-ym') dateText = `${tc.year}.${mm}`;
    else if (tc.dateFmt === 'zh-ymd') dateText = `${tc.year}年${tc.month}月${tc.day}日`;
    else if (tc.dateFmt === 'zh-ym') dateText = `${tc.year}年${tc.month}月`;
    else if (tc.dateFmt === 'zh-y') dateText = `${tc.year}年`;
    else dateText = `${tc.year}/${mm}-${tc.year}/12`;

    let num;
    if (tc.numMode === 'fourDigitSample') num = tc.numOffset % 2 === 0 ? 1019 : 1354;
    else if (tc.numMode === 'yearlike4') num = 1900 + (tc.numOffset % 199);
    else num = 1000 + tc.numOffset;

    let denom;
    if (tc.numMode === 'fourDigitSample') {
      denom = 1501;
    } else if (tc.denomKind === 'monthPrefix5') {
      const mPrefix = (tc.month >= 10 ? tc.month : 10 + (tc.month % 3));
      denom = mPrefix * 1000 + tc.denomPad; // e.g. 12345 (starts with 10..12!)
    } else if (tc.denomKind === 'monthPrefix4') {
      denom = Math.max(num, 1100 + (tc.denomPad % 199));
    } else {
      denom = num + tc.denomPad;
    }

    const ratioCanon = `${num}/${denom}`;
    const ratioDisp = tc.useCommas ? `${formatWithComma(num)}/${formatWithComma(denom)}` : ratioCanon;
    const pct = Math.round((num / denom) * 1000) / 10;
    const pctStr = Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;

    // 1. stripCalendarDates preserves 4-digit ratio verbatim
    const prose = `截至 ${dateText}，样本覆盖 ${ratioDisp}${tc.quantifier}（${pctStr}），台账展示 ${ratioDisp} / ${pctStr}。`;
    const stripped = stripCalendarDates(prose);
    assert.ok(stripped.includes(ratioDisp), `stripCalendarDates corrupted ratio "${ratioDisp}" in "${prose}" -> "${stripped}"`);

    // 2. Registered ratio + valid calendar date -> zero unregistered findings
    const registered = new Set([ratioCanon, String(num), String(denom), pctStr, String(pct)]);
    const cleanHits = scanUnregisteredNumbers(prose, registered);
    assert.equal(
      cleanHits.size,
      0,
      `registered 4-digit ratio + valid date "${dateText}" must yield 0 unregistered hits, got ${JSON.stringify([...cleanHits])}`,
    );

    // 3. Unregistered ratio -> MUST be caught as full ratio (NEVER silently eaten!)
    const rogueHits = scanUnregisteredNumbers(prose, new Set([pctStr, String(pct)]));
    assert.ok(
      rogueHits.has(ratioCanon),
      `unregistered 4-digit ratio "${ratioCanon}" must be caught intact, got ${JSON.stringify([...rogueHits])}`,
    );

    // 4. Unregistered year-like decimals ("1999.5" and "2026.05 元") MUST NOT be eaten as dates
    const decHits = scanUnregisteredNumbers(`测试 1999.5 与 ${tc.year}.${mm} 元`, new Set());
    assert.ok(decHits.has('1999.5'), `1999.5 must not be eaten as date, got ${JSON.stringify([...decHits])}`);
    assert.ok(decHits.has(`${tc.year}.${mm}`), `${tc.year}.${mm} 元 must not be eaten as date, got ${JSON.stringify([...decHits])}`);
  }, { name: 'quali_date_regex_vs_4digit_ratios', runs: 60 });

  // 10b. Seeded E2E property: unbound auxiliary metrics pass, bound omission fails, unregistered prose number fails
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-prop-c10-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const gateCaseGen = gen.record({
    num: gen.int(1000, 1499),
    auxCount: gen.int(1, 3),
    auxNum: gen.int(11, 49),
    rogueNum: gen.int(2100, 3900),
    bindVia: gen.constantFrom('metric_refs', 'diagram_only'),
  });

  let iter = 0;
  await assertPropertyAsync(gateCaseGen, async ({ num, auxCount, auxNum, rogueNum, bindVia }) => {
    iter += 1;
    const baseDir = path.join(tmp, `case-${iter}`);
    const runDir = path.join(baseDir, 'run');
    fs.mkdirSync(runDir, { recursive: true });

    const denom = 1501;
    const pct = Math.round((num / denom) * 1000) / 10;
    const pctStr = Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
    const ratioStr = `${num}/${denom}`;

    const csvPath = path.join(baseDir, 'corpus.csv');
    fs.writeFileSync(csvPath, [
      'id,author,role,text,context',
      'r1,用户甲,consumer_spontaneous,整体脚感扎实稳定，日常慢跑体验很放心,帖A',
      'r2,用户乙,consumer_spontaneous,中底回弹均衡，长距离穿着支撑可靠,帖B',
      'r3,用户丙,counter_signal,鞋面在闷热天气偏厚，透气性一般,帖C',
    ].join('\n'), 'utf8');

    const cfgPath = path.join(baseDir, 'corpus-config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      datasets: [{
        dataset_id: 'ds1',
        source_id: 'ds1',
        path: csvPath,
        format: 'csv',
        provenance: 'source',
        coverage: 'full',
        role: '原始评论',
        text_field: 'text',
        actor_field: 'author',
        locator_fields: ['id'],
        context_field: 'context',
        evidence_role_field: 'role',
      }],
    }, null, 2), 'utf8');
    assert.equal((await runQuali(['ingest', cfgPath, runDir])).status, 0);

    fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify({
      schema_version: '2.0',
      entries: [
        { evidence_id: 'ev-1', record_id: 'ds1__r1', source_id: 'ds1', dataset_id: 'ds1', locator: 'r1', actor_identity: '用户甲', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E01', text: '整体脚感扎实稳定，日常慢跑体验很放心', context: '帖A' },
        { evidence_id: 'ev-2', record_id: 'ds1__r2', source_id: 'ds1', dataset_id: 'ds1', locator: 'r2', actor_identity: '用户乙', identity_status: 'inferred', evidence_role: 'experience_detail', handle: 'E02', text: '中底回弹均衡，长距离穿着支撑可靠', context: '帖B' },
        { evidence_id: 'ev-3', record_id: 'ds1__r3', source_id: 'ds1', dataset_id: 'ds1', locator: 'r3', actor_identity: '用户丙', identity_status: 'inferred', evidence_role: 'counter_signal', handle: 'E03', text: '鞋面在闷热天气偏厚，透气性一般', context: '帖C' },
      ],
    }, null, 2), 'utf8');

    fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
      schema_version: '2.0',
      claims: [{
        claim_id: 'C1',
        claim: '评论集中呈现稳定支撑正向体验，同时存在透气性边界反馈。',
        support_ids: ['ev-1', 'ev-2'],
        counter_ids: ['ev-3'],
        confidence: '中',
        confidence_reason: '两名独立用户支撑并附一条边界反证',
        boundary: '仅限当前评论样本',
        status: 'approved',
      }],
    }, null, 2), 'utf8');

    const auxMetrics = Array.from({ length: auxCount }, (_, k) => {
      const aNum = auxNum + k;
      const aDen = 100;
      return {
        metric_id: `aux-backup-${k + 1}`,
        kind: 'ratio',
        label: `辅助交叉备份项${k + 1}`,
        numerator: aNum,
        denominator: aDen,
        percentage: aNum,
        filter: `辅助交叉备份条件${k + 1}`,
        generation: 'quali corpus aggregate --by code --cross segment',
        report_tokens: [`${aNum}/${aDen}`, `${aNum}%`],
      };
    });

    const coreMetric = {
      metric_id: 'm-core-4d',
      kind: 'ratio',
      label: '稳定支撑正向占比',
      numerator: num,
      denominator: denom,
      percentage: pct,
      filter: '全量 1501 条样本',
      generation: 'quali corpus aggregate --by code',
      report_tokens: [ratioStr, pctStr],
    };
    const omittedBoundMetric = {
      metric_id: 'm-bound-extra',
      kind: 'scalar',
      label: '专项绑定中位字数',
      value: 47,
      unit: '字',
      denominator_note: '测试绑定遗漏场景',
      filter: '专项样本',
      generation: 'quali corpus profile',
      report_tokens: ['47字'],
    };

    fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify({
      schema_version: '2.0',
      metrics: [coreMetric, ...auxMetrics],
    }, null, 2), 'utf8');

    const baseSpec = {
      schema_version: '2.0',
      method: 'inductive-thematic',
      meta: {
        title: '四位比例与门禁校准属性测试报告',
        subtitle: '验证辅助备份指标放行与绑定指标严格门禁',
        method_name: '通用归纳主题分析',
        report_type: '定性分析报告',
        data_scope: '测试样本',
        date_range: '2026/01-2026/12',
        sample_size: '3 条演示原音',
        analysis_date: '2026-12-11',
      },
      executive: {
        headline: '稳定支撑评价占优，透气性构成主要场景边界。',
        summary: bindVia === 'metric_refs'
          ? `在 2026年3月（2026/03）样本中，稳定支撑正向占比达 ${ratioStr} 条（${pctStr}）。`
          : '在 2026年3月（2026/03）样本中，稳定支撑评价集中呈现正向反馈。',
        key_conclusions: ['稳定支撑构成核心口碑锚点，闷热透气形成边界反证。'],
        recommendations: ['围绕透气与稳定平衡开展下一轮定向验证。'],
        overall_confidence: '中',
        decision_boundary: '仅反映当前测试语料，不代表总体。',
        confirmation_scope: '已在方案确认环节锁定通用归纳主题分析。',
      },
      data_sources: [{
        source_id: 'ds1',
        label: '原始评论',
        provenance: 'source',
        coverage: 'full',
        record_count: 3,
        evidence_role: 'consumer_spontaneous',
      }],
      sample_ledger: ['演示原音 3 条，关联全量 1501 条聚合口径。'],
      field_and_role_ledger: ['评论归属 consumer_spontaneous。'],
      method_visual: {
        headline: '核心主题频次结构',
        diagnostic_level: 'full_thematic',
        codebook_summary: '聚焦稳定支撑与透气边界。',
        themes: [{
          theme_id: 'T1',
          name: '稳定支撑正向评价',
          definition: '对脚感稳定与中底支撑的正向反馈',
          count: num,
          denominator: denom,
          percentage: pct,
          metric_id: 'm-core-4d',
          tension: '稳定与透气之间存在体感权衡',
          counter_note: '含闷热透气边界反证',
          evidence_ids: ['ev-1', 'ev-2', 'ev-3'],
          claim_ids: ['C1'],
        }],
        frequency_metric_ids: ['m-core-4d'],
      },
      claim_refs: ['C1'],
      metric_refs: bindVia === 'metric_refs' ? ['m-core-4d'] : [],
      appendix: {
        sampling: ['全量读取演示原音。'],
        parameters: ['单源编译。'],
        limitations: ['属性测试样本。'],
        next_steps: ['扩大样本。'],
      },
    };

    assert.ok(collectBoundMetricIds(baseSpec).has('m-core-4d'));
    assert.equal(collectBoundMetricIds(baseSpec).has('aux-backup-1'), false);

    // 1. Clean run with unbound auxiliary metrics + 4-digit ratio + valid dates MUST PASS
    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(baseSpec, null, 2), 'utf8');
    assert.equal((await runQuali(['render', runDir])).status, 0);
    const chkClean = await runQuali(['check', runDir, '--no-register-handoff']);
    assert.equal(chkClean.status, 0, `clean Q-03 run failed: ${chkClean.stdout}\n${chkClean.stderr}`);

    // 2. Adding a bound metric omitted from prose/diagram MUST fail missing_metric_token
    fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify({
      schema_version: '2.0',
      metrics: [coreMetric, omittedBoundMetric, ...auxMetrics],
    }, null, 2), 'utf8');
    const omittedSpec = structuredClone(baseSpec);
    omittedSpec.metric_refs = [...omittedSpec.metric_refs, 'm-bound-extra'];
    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(omittedSpec, null, 2), 'utf8');
    assert.equal((await runQuali(['render', runDir])).status, 0);
    const chkOmit = await runQuali(['check', runDir, '--no-register-handoff']);
    assert.equal(chkOmit.status, 1);
    assert.ok(
      JSON.parse(chkOmit.stdout).errors.some((e) => e.code === 'missing_metric_token' && e.message.includes('m-bound-extra')),
      `omitted bound metric must fail missing_metric_token, got ${chkOmit.stdout}`,
    );

    // 3. Injecting an unregistered 4-digit ratio in prose MUST fail unregistered_report_number
    fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify({
      schema_version: '2.0',
      metrics: [coreMetric, ...auxMetrics],
    }, null, 2), 'utf8');
    const rogueRatio = `${rogueNum}/${rogueNum + 500}`;
    const rogueSpec = structuredClone(baseSpec);
    rogueSpec.executive.summary += ` 未登记比例 ${rogueRatio}。`;
    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(rogueSpec, null, 2), 'utf8');
    assert.equal((await runQuali(['render', runDir])).status, 0);
    const chkRogue = await runQuali(['check', runDir, '--no-register-handoff']);
    assert.equal(chkRogue.status, 1);
    assert.ok(
      JSON.parse(chkRogue.stdout).errors.some((e) => e.code === 'unregistered_report_number' && e.message.includes(rogueRatio)),
      `unregistered 4-digit ratio ${rogueRatio} must be caught, got ${chkRogue.stdout}`,
    );
  }, { name: 'quali_q03_metric_gate_and_ratio_e2e', runs: 10 });
});

test('Class 11: corpus prepack -> expand 100% lossless row-expansion invariant (zero dropped duplicates, immutable origin columns, upstream column protection, and strict failure guards)', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-prop-c11-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const BASE_TEXTS = [
    '鞋底防滑一般，雨天走瓷砖容易打滑',
    '雨天湿滑路面抓地力偏弱，鞋底略滑',
    '定价偏贵涨价太快，性价比不如旧款',
    '原价太高不太划算，等打折才有性价比',
    '尺码偏小半码，前掌鞋楦偏窄有点挤脚',
    '宽脚穿着前掌挤脚，建议尺码选大半码',
    '客服响应慢吞吞，物流发货拖了好几天',
    'BrandA cushioning feels great for daily runs',
    '666',
    '',
    '   \t\n  ',
    '！！！😂😂👍',
    '。。。---???',
  ];
  const WS_PREFIXES = ['', '  ', '\t'];
  const WS_SUFFIXES = ['', '   ', '\n'];
  const GROUPS = ['BrandA', 'BrandB', 'BrandC'];
  const TIERS = ['top_10pct', 'mid', 'tail'];

  const rowSpecGen = gen.record({
    textIdx: gen.int(0, BASE_TEXTS.length - 1),
    wsPre: gen.constantFrom(...WS_PREFIXES),
    wsSuf: gen.constantFrom(...WS_SUFFIXES),
    flipCase: gen.bool(),
    group: gen.constantFrom(...GROUPS),
    engagement: gen.int(0, 500),
    score: gen.int(1, 10),
    tier: gen.constantFrom(...TIERS),
    upstreamTag: gen.constantFrom('exp_pos', 'exp_neg', 'exp_neutral'),
  });

  const caseGen = gen.record({
    rows: gen.array(rowSpecGen, { minLength: 6, maxLength: 36 }),
    codingMode: gen.constantFrom('cluster_only', 'unit_only', 'hybrid_with_override'),
    noiseHandling: gen.constantFrom('noise_code_flag', 'explicit_cluster_noise'),
    overrideIdx: gen.int(0, 35),
    negKind: gen.constantFrom('drop_unit', 'dup_unit', 'mutate_origin_text', 'collide_upstream'),
  });

  const ORIGIN_KEYS = [
    'record_id', 'source_id', 'dataset_id', 'locator', 'actor_identity',
    'identity_status', 'evidence_role', 'parent_id', 'thread_id',
    'timestamp', 'engagement', 'group', 'text', 'context', 'raw_meta',
  ];

  let iter = 0;
  await assertPropertyAsync(caseGen, async ({ rows, codingMode, noiseHandling, overrideIdx, negKind }) => {
    iter += 1;
    const caseDir = path.join(tmp, `case-${iter}`);
    fs.mkdirSync(caseDir, { recursive: true });

    const corpusRecords = rows.map((spec, idx) => {
      const base = BASE_TEXTS[spec.textIdx];
      const textBody = spec.flipCase ? base.toUpperCase() : base;
      const text = base === '' ? '' : `${spec.wsPre}${textBody}${spec.wsSuf}`;
      return {
        record_id: `pds__r${idx + 1}`,
        source_id: 'pds',
        dataset_id: 'pds',
        locator: `r${idx + 1}`,
        actor_identity: `Actor${(idx % 9) + 1}`,
        identity_status: idx % 2 === 0 ? 'inferred' : 'unknown',
        evidence_role: 'consumer_spontaneous',
        parent_id: null,
        thread_id: `th-${(idx % 4) + 1}`,
        timestamp: `2026-04-${String((idx % 28) + 1).padStart(2, '0')}T10:00:00Z`,
        engagement: spec.engagement,
        group: spec.group,
        text,
        context: `贴子${(idx % 5) + 1}`,
        raw_meta: { score: spec.score, seq: idx + 1 },
        upstream_tier: spec.tier,
        upstream_tag: spec.upstreamTag,
      };
    });

    const corpusPath = path.join(caseDir, 'upstream-corpus.jsonl');
    fs.writeFileSync(corpusPath, `${corpusRecords.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');

    // 1. Prepack determinism & 100% lossless partition invariant
    const preDir1 = path.join(caseDir, 'pre1');
    const preDir2 = path.join(caseDir, 'pre2');
    const p1 = await runQuali(['corpus', 'prepack', corpusPath, '--out-dir', preDir1, '--max-clusters', '6', '--min-cluster-size', '1']);
    const p2 = await runQuali(['corpus', 'prepack', corpusPath, '--out-dir', preDir2, '--max-clusters', '6', '--min-cluster-size', '1']);
    assert.equal(p1.status, 0, `prepack #1 failed: ${p1.stderr}`);
    assert.equal(p2.status, 0, `prepack #2 failed: ${p2.stderr}`);

    for (const f of ['unit-map.json', 'unique-units.jsonl', 'clusters.json', 'cluster-audit.md']) {
      assert.equal(
        fs.readFileSync(path.join(preDir1, f), 'utf8'),
        fs.readFileSync(path.join(preDir2, f), 'utf8'),
        `prepack ${f} must be byte-deterministic`,
      );
    }

    const unitMap = JSON.parse(fs.readFileSync(path.join(preDir1, 'unit-map.json'), 'utf8'));
    const clustersDoc = JSON.parse(fs.readFileSync(path.join(preDir1, 'clusters.json'), 'utf8'));
    const mappedIds = Object.values(unitMap.unit_to_record_ids).flat();
    assert.equal(mappedIds.length, corpusRecords.length, 'unit_to_record_ids must cover 100% of records with zero drops');
    assert.deepEqual(new Set(mappedIds), new Set(corpusRecords.map((r) => r.record_id)), 'exact record_id set equality');
    const clusterRecTotal = clustersDoc.clusters.reduce((s, c) => s + c.record_count, 0);
    assert.equal(clusterRecTotal + unitMap.noise_records, corpusRecords.length, 'cluster + noise records === total');
    assert.equal(unitMap.exact_duplicate_records, corpusRecords.length - unitMap.unique_units);

    // 2. Construct valid coded inputs according to codingMode & noiseHandling
    const codedArgs = [];
    const expectedCodeByRecordId = new Map();
    const hasNoise = unitMap.noise_units > 0;
    const useNoiseFlag = hasNoise && noiseHandling === 'noise_code_flag';

    if (codingMode === 'cluster_only') {
      const clusterRows = clustersDoc.clusters.map((c) => ({
        cluster_id: c.cluster_id,
        code: `theme_${c.cluster_id}`,
        sentiment: 'mixed',
      }));
      if (hasNoise && !useNoiseFlag) {
        clusterRows.push({ cluster_id: 'NOISE', code: 'noise_bucket', sentiment: 'neutral' });
      }
      const cPath = path.join(caseDir, 'coded-clusters.json');
      fs.writeFileSync(cPath, JSON.stringify(clusterRows, null, 2), 'utf8');
      codedArgs.push('--coded', cPath);
      for (const u of unitMap.units) {
        const expected = u.is_noise
          ? (useNoiseFlag ? 'noise_auto' : 'noise_bucket')
          : `theme_${u.cluster_id}`;
        for (const rid of u.record_ids) expectedCodeByRecordId.set(rid, expected);
      }
    } else if (codingMode === 'unit_only') {
      const unitRows = [];
      for (const u of unitMap.units) {
        if (u.is_noise && useNoiseFlag) {
          for (const rid of u.record_ids) expectedCodeByRecordId.set(rid, 'noise_auto');
          continue;
        }
        const label = u.is_noise ? 'noise_unit' : `unit_theme_${u.unit_id}`;
        unitRows.push({ unit_id: u.unit_id, code: label, tags: [u.cluster_id] });
        for (const rid of u.record_ids) expectedCodeByRecordId.set(rid, label);
      }
      if (unitRows.length === 0) {
        // All-noise corpus with --noise-code: supply explicit NOISE cluster so --coded is non-empty
        const fallbackPath = path.join(caseDir, 'coded-noise.jsonl');
        fs.writeFileSync(fallbackPath, `${JSON.stringify({ cluster_id: 'NOISE', code: 'noise_explicit' })}\n`, 'utf8');
        codedArgs.push('--coded', fallbackPath);
        for (const r of corpusRecords) expectedCodeByRecordId.set(r.record_id, 'noise_explicit');
      } else {
        const uPath = path.join(caseDir, 'coded-units.jsonl');
        fs.writeFileSync(uPath, `${unitRows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
        codedArgs.push('--coded', uPath);
      }
    } else {
      // hybrid_with_override: cluster base + unit override on first non-noise unit + record override on chosen record
      const clusterRows = clustersDoc.clusters.map((c) => ({
        cluster_id: c.cluster_id,
        code: `cluster_${c.cluster_id}`,
        sentiment: 'neutral',
      }));
      if (hasNoise && !useNoiseFlag) {
        clusterRows.push({ cluster_id: 'NOISE', code: 'noise_bucket', sentiment: 'neutral' });
      }
      const cPath = path.join(caseDir, 'coded-hybrid-clusters.json');
      fs.writeFileSync(cPath, JSON.stringify(clusterRows, null, 2), 'utf8');
      codedArgs.push('--coded', cPath);
      for (const u of unitMap.units) {
        const expected = u.is_noise
          ? (useNoiseFlag ? 'noise_auto' : 'noise_bucket')
          : `cluster_${u.cluster_id}`;
        for (const rid of u.record_ids) expectedCodeByRecordId.set(rid, expected);
      }

      const firstSubstantive = unitMap.units.find((u) => !u.is_noise);
      if (firstSubstantive) {
        const uPath = path.join(caseDir, 'coded-hybrid-unit.jsonl');
        fs.writeFileSync(uPath, `${JSON.stringify({ unit_id: firstSubstantive.unit_id, code: 'unit_override_theme', sentiment: 'positive' })}\n`, 'utf8');
        codedArgs.push('--coded', uPath);
        for (const rid of firstSubstantive.record_ids) expectedCodeByRecordId.set(rid, 'unit_override_theme');
      }

      const targetRec = corpusRecords[overrideIdx % corpusRecords.length];
      const rPath = path.join(caseDir, 'coded-hybrid-rec.jsonl');
      fs.writeFileSync(rPath, `${JSON.stringify({ record_id: targetRec.record_id, code: 'record_override_theme', sentiment: 'negative' })}\n`, 'utf8');
      codedArgs.push('--coded', rPath);
      expectedCodeByRecordId.set(targetRec.record_id, 'record_override_theme');
    }

    const outDatasetPath = path.join(caseDir, 'analysis-dataset.jsonl');
    const expArgs = [
      'corpus', 'expand', corpusPath,
      '--unit-map', preDir1,
      ...codedArgs,
      ...(useNoiseFlag ? ['--noise-code', 'noise_auto'] : []),
      '--out', outDatasetPath,
    ];
    const expRes = await runQuali(expArgs);
    assert.equal(expRes.status, 0, `expand failed (mode=${codingMode}, noise=${noiseHandling}):\n${expRes.stderr}\n${expRes.stdout}`);

    // 3. Assert 100% row-expansion invariant, origin immutability, upstream column preservation, and exact labels
    const expandedRows = fs.readFileSync(outDatasetPath, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(expandedRows.length, corpusRecords.length, 'expanded row count must equal original corpus count (zero dropped duplicates)');
    assert.deepEqual(
      expandedRows.map((r) => r.record_id),
      corpusRecords.map((r) => r.record_id),
      'expanded record_id sequence must match original corpus 100%',
    );
    for (let i = 0; i < corpusRecords.length; i += 1) {
      const orig = corpusRecords[i];
      const got = expandedRows[i];
      for (const k of ORIGIN_KEYS) {
        assert.deepEqual(got[k], orig[k], `immutable origin column ${k} drifted on ${orig.record_id}`);
      }
      assert.equal(got.upstream_tier, orig.upstream_tier, 'upstream derived column upstream_tier must survive untouched');
      assert.equal(got.upstream_tag, orig.upstream_tag, 'upstream derived column upstream_tag must survive untouched');
      assert.equal(got.code, expectedCodeByRecordId.get(orig.record_id), `code mismatch on ${orig.record_id}`);
    }

    // 4. Verify downstream corpus aggregate preserves 100% denominator (zero duplicate-drop distortion)
    const aggRes = await runQuali([
      'corpus', 'aggregate', outDatasetPath,
      '--corpus', corpusPath,
      '--by', 'code',
      '--partition', 'prop-theme',
    ]);
    assert.equal(aggRes.status, 0, `aggregate after expand failed: ${aggRes.stderr}`);
    const aggJson = JSON.parse(aggRes.stdout);
    assert.equal(aggJson.denominator, corpusRecords.length, 'aggregate denominator must equal 100% of original records');
    assert.equal(aggJson.partition_sum, corpusRecords.length);

    // 5. Negative invariant probes (each MUST fail loudly and write zero output)
    const fullUnitRows = unitMap.units.map((u) => ({ unit_id: u.unit_id, code: u.is_noise ? 'noise' : 'ok' }));
    const negOut = path.join(caseDir, 'neg-should-not-exist.jsonl');

    if (negKind === 'drop_unit' && fullUnitRows.length >= 2) {
      const dropPath = path.join(caseDir, 'neg-drop.jsonl');
      fs.writeFileSync(dropPath, `${fullUnitRows.slice(1).map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
      const res = await runQuali(['corpus', 'expand', corpusPath, '--unit-map', preDir1, '--coded', dropPath, '--out', negOut]);
      assert.equal(res.status, 1, 'dropping a unit MUST fail loudly');
      assert.equal(fs.existsSync(negOut), false);
    } else if (negKind === 'dup_unit') {
      const dupPath = path.join(caseDir, 'neg-dup.jsonl');
      fs.writeFileSync(dupPath, `${[...fullUnitRows, fullUnitRows[0]].map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
      const res = await runQuali(['corpus', 'expand', corpusPath, '--unit-map', preDir1, '--coded', dupPath, '--out', negOut]);
      assert.equal(res.status, 1, 'duplicate unit_id MUST fail loudly');
      assert.equal(fs.existsSync(negOut), false);
    } else if (negKind === 'mutate_origin_text') {
      const baseUnitPath = path.join(caseDir, 'neg-base.jsonl');
      const mutRecPath = path.join(caseDir, 'neg-mut-rec.jsonl');
      fs.writeFileSync(baseUnitPath, `${fullUnitRows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
      fs.writeFileSync(mutRecPath, `${JSON.stringify({ record_id: corpusRecords[0].record_id, text: `${corpusRecords[0].text} [TAMPERED]`, code: 'x' })}\n`, 'utf8');
      const res = await runQuali(['corpus', 'expand', corpusPath, '--unit-map', preDir1, '--coded', baseUnitPath, '--coded', mutRecPath, '--out', negOut]);
      assert.equal(res.status, 1, 'origin text mutation MUST fail loudly');
      assert.equal(fs.existsSync(negOut), false);
    } else if (negKind === 'collide_upstream') {
      const collPath = path.join(caseDir, 'neg-collide.jsonl');
      const collRows = unitMap.units.map((u) => ({ unit_id: u.unit_id, code: 'ok', upstream_tag: 'NEW_DIFFERENT_TAG' }));
      fs.writeFileSync(collPath, `${collRows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
      const blockRes = await runQuali(['corpus', 'expand', corpusPath, '--unit-map', preDir1, '--coded', collPath, '--out', negOut]);
      assert.equal(blockRes.status, 1, 'colliding upstream derived column MUST fail without --conflict-prefix');
      assert.equal(fs.existsSync(negOut), false);

      const okPrefixOut = path.join(caseDir, 'ok-prefixed.jsonl');
      const okPrefixRes = await runQuali(['corpus', 'expand', corpusPath, '--unit-map', preDir1, '--coded', collPath, '--conflict-prefix', 'calibrated_', '--out', okPrefixOut]);
      assert.equal(okPrefixRes.status, 0, `--conflict-prefix should resolve upstream collision cleanly: ${okPrefixRes.stderr}`);
      const prefRows = fs.readFileSync(okPrefixOut, 'utf8').trim().split('\n').map(JSON.parse);
      for (let i = 0; i < corpusRecords.length; i += 1) {
        assert.equal(prefRows[i].upstream_tag, corpusRecords[i].upstream_tag, 'upstream_tag must remain 100% untouched');
        assert.equal(prefRows[i].calibrated_upstream_tag, 'NEW_DIFFERENT_TAG', 'calibrated_upstream_tag must be written consistently across all rows');
      }
    }
  }, { name: 'quali_q02_prepack_expand_lossless_invariant', runs: 30 });
});

test('Class 12: ingest --from-quanti-analysis + --where slicing invariants (matched + excluded === total, partial iff matched < total, record_id subset preservation, exploratory_upstream_segment exactness)', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-prop-c12-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const TIERS = ['top_5pct', 'mid_tier', 'baseline'];
  const SCORES = [1, 3, 5];
  const BRANDS = ['BrandA', 'BrandB', 'BrandC'];
  const EXP_COLS = ['viral_tier', 'score_bucket', 'is_vip'];

  const rowGen = gen.record({
    brand: gen.constantFrom(...BRANDS),
    viral_tier: gen.constantFrom(...TIERS),
    score_bucket: gen.constantFrom(...SCORES),
    is_vip: gen.bool(),
    likes: gen.int(100, 5000),
    textIdx: gen.int(1, 50),
  });

  const caseGen = gen.record({
    rows: gen.array(rowGen, { minLength: 3, maxLength: 14 }),
    useTierFilter: gen.bool(),
    tierVals: gen.uniqueArray(gen.constantFrom(...TIERS), { minLength: 1, maxLength: 3 }),
    useScoreFilter: gen.bool(),
    scoreVals: gen.uniqueArray(gen.constantFrom(...SCORES), { minLength: 1, maxLength: 2 }),
    useVipFilter: gen.bool(),
    vipVal: gen.bool(),
    groupField: gen.constantFrom(null, 'brand', 'viral_tier', 'score_bucket'),
    exploratoryCols: gen.uniqueArray(gen.constantFrom(...EXP_COLS), { minLength: 0, maxLength: 2 }),
  });

  let iter = 0;
  await assertPropertyAsync(caseGen, async (tc) => {
    iter += 1;
    const caseDir = path.join(tmp, `c12-${iter}`);
    const rawDir = path.join(caseDir, 'raw');
    const quantiDir = path.join(caseDir, 'quanti-run');
    const qualiOut = path.join(caseDir, 'quali-out');
    fs.mkdirSync(rawDir, { recursive: true });
    fs.mkdirSync(quantiDir, { recursive: true });

    const rawCsvPath = path.join(rawDir, 'notes.csv');
    fs.writeFileSync(rawCsvPath, 'id,brand,likes,text\n1,BrandA,100,seed\n', 'utf8');

    const datasetRows = tc.rows.map((r, i) => ({
      record_id: `quanti_prop_${iter}__r${String(i + 1).padStart(3, '0')}`,
      row_id: `quanti_prop_${iter}__r${String(i + 1).padStart(3, '0')}`,
      source_id: 'raw-notes',
      source_row: i + 2,
      brand: r.brand,
      likes: r.likes,
      viral_tier: r.viral_tier,
      score_bucket: r.score_bucket,
      is_vip: r.is_vip,
      text: `属性测试样本笔记编号${r.textIdx}_${i + 1}`,
    }));

    const dsPath = path.join(quantiDir, 'enriched-dataset.jsonl');
    const dsBody = `${datasetRows.map((r) => JSON.stringify(r)).join('\n')}\n`;
    fs.writeFileSync(dsPath, dsBody, 'utf8');
    const dsSha = sha256(dsBody);

    const resPath = path.join(quantiDir, 'analysis-results.json');
    const resBody = `${JSON.stringify({ schema_version: '3.1', results: { n: { kind: 'scalar', value: datasetRows.length } } }, null, 2)}\n`;
    fs.writeFileSync(resPath, resBody, 'utf8');
    const resSha = sha256(resBody);

    const repPath = path.join(quantiDir, 'analysis-report.md');
    const repBody = `# Quanti Prop Report ${iter}\n`;
    fs.writeFileSync(repPath, repBody, 'utf8');
    const repSha = sha256(repBody);

    const upSiPath = path.join(quantiDir, 'source-index.json');
    assert.equal((await invokeFactCheck(['ledger', 'init', upSiPath, '--source-root', '..'])).status, 0);
    assert.equal((await invokeFactCheck([
      'ledger', 'register', upSiPath, '--json-stdin', '--stamp', '--strict-files',
    ], {
      stdin: JSON.stringify({
        source_id: 'raw-notes',
        origin: { path: 'raw/notes.csv' },
        provenance: 'source',
        coverage: { status: 'full', read_scope: null, reason: null, impact_if_incomplete: null },
        audit_layer: { mode: 'source_file' },
        meta: { kind: 'workbook', role: '原始笔记数据' },
      }),
    })).status, 0);

    const vaPath = path.join(quantiDir, 'verified-analysis.json');
    fs.writeFileSync(vaPath, JSON.stringify({
      contract_version: 'verified-analysis/1.0.0',
      source_id: `quanti-prop-${iter}`,
      report_path: 'analysis-report.md',
      kind: 'document',
      role: '属性测试已验证定量分析',
      method: 'planners-quanti-box/v4',
      source_index: 'source-index.json',
      derived_from_sources: ['raw-notes'],
      artifacts: [
        { role: 'analysis_results', path: 'analysis-results.json', sha256: resSha },
        { role: 'report_markdown', path: 'analysis-report.md', sha256: repSha },
        {
          role: 'analysis_dataset',
          path: 'enriched-dataset.jsonl',
          sha256: dsSha,
          row_count: datasetRows.length,
          derived_columns: ['viral_tier', 'score_bucket', 'is_vip'],
          exploratory_columns: tc.exploratoryCols,
        },
      ],
    }, null, 2), 'utf8');

    // Build CLI args and independent oracle expected match list
    const args = ['ingest', '--from-quanti-analysis', quantiDir, qualiOut];
    const activeWhereCols = [];
    if (tc.useTierFilter) {
      args.push('--where', `viral_tier=${tc.tierVals.join(',')}`);
      activeWhereCols.push('viral_tier');
    }
    if (tc.useScoreFilter) {
      args.push('--where', `score_bucket=${tc.scoreVals.join(',')}`);
      activeWhereCols.push('score_bucket');
    }
    if (tc.useVipFilter) {
      args.push('--where', `is_vip=${String(tc.vipVal)}`);
      activeWhereCols.push('is_vip');
    }
    if (tc.groupField) {
      args.push('--group-field', tc.groupField);
    }

    const expectedMatched = datasetRows.filter((row) => {
      if (tc.useTierFilter && !tc.tierVals.includes(row.viral_tier)) return false;
      if (tc.useScoreFilter && !tc.scoreVals.includes(row.score_bucket)) return false;
      if (tc.useVipFilter && row.is_vip !== tc.vipVal) return false;
      return true;
    });

    const total = datasetRows.length;
    const expectedMatchedCount = expectedMatched.length;
    const expectedExcludedCount = total - expectedMatchedCount;

    const ingRes = await runQuali(args);

    if (expectedMatchedCount === 0) {
      assert.notEqual(ingRes.status, 0, '0-row slice MUST fail fast');
      assert.equal(fs.existsSync(qualiOut), false, '0-row slice failure MUST leave zero files on disk');
      return;
    }

    assert.equal(ingRes.status, 0, `expected ingest to succeed: ${ingRes.stderr}`);
    const outJson = JSON.parse(ingRes.stdout);
    const qh = outJson.quanti_handoff;

    // 1. Exact slice arithmetic parity: matched + excluded === total
    assert.equal(qh.matched_records, expectedMatchedCount);
    assert.equal(qh.excluded_records, expectedExcludedCount);
    assert.equal(qh.upstream_total_records, total);
    assert.equal(qh.matched_records + qh.excluded_records, qh.upstream_total_records);

    // 2. Automatic `partial` iff matched < total (`full` iff matched === total)
    const expectPartial = expectedMatchedCount < total;
    const siPath = path.join(qualiOut, 'source-index.json');
    const siDoc = JSON.parse(fs.readFileSync(siPath, 'utf8'));
    assert.equal(qh.coverage_status, expectPartial ? 'partial' : 'full');
    assert.equal(siDoc.sources[0].coverage.status, expectPartial ? 'partial' : 'full');
    if (expectPartial) {
      assert.ok(siDoc.sources[0].coverage.read_scope.includes(`(${expectedMatchedCount}/${total} records)`));
      assert.ok(
        siDoc.blind_spots.some((b) => b.gap_scope.includes(`${expectedExcludedCount}/${total} records excluded`)),
        'partial slice MUST append exact excluded/total blind spot',
      );
    } else {
      assert.equal(siDoc.blind_spots.some((b) => b.gap_scope.includes('excluded by quantitative slice filter')), false);
    }

    // 3. Exact record_id subset & order preservation + complete raw_meta propagation
    const corpusRows = fs.readFileSync(path.join(qualiOut, 'normalized-corpus.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.deepEqual(
      corpusRows.map((r) => r.record_id),
      expectedMatched.map((r) => r.record_id),
      'preserved record_id sequence must equal exact oracle subset',
    );
    for (let i = 0; i < corpusRows.length; i += 1) {
      assert.deepEqual(corpusRows[i].raw_meta, expectedMatched[i], 'raw_meta must preserve 100% of upstream columns verbatim');
      if (tc.groupField) {
        assert.equal(corpusRows[i].group, String(expectedMatched[i][tc.groupField]));
      }
    }

    // 4. exploratory_upstream_segment exactness (both active filter/group usage & carried/inherited exploratory columns)
    const expSet = new Set(tc.exploratoryCols);
    const expectAnyExp = tc.exploratoryCols.length > 0;
    const expectActiveExp = tc.exploratoryCols.filter((c) => activeWhereCols.includes(c) || tc.groupField === c);
    const expectInheritedExp = tc.exploratoryCols.filter((c) => !expectActiveExp.includes(c));
    assert.equal(qh.exploratory_upstream_segment, expectAnyExp);
    assert.deepEqual([...qh.exploratory_active_columns].sort(), [...expectActiveExp].sort());
    assert.deepEqual([...qh.exploratory_inherited_columns].sort(), [...expectInheritedExp].sort());
    assert.equal(
      siDoc.blind_spots.some((b) => b.gap_scope.includes('exploratory_upstream_segment')),
      expectAnyExp,
    );
    assert.equal(expSet.size > 0, expectAnyExp);

    // 5. Strict fact-check ledger validation passes with zero errors and zero warnings
    const fcVal = await invokeFactCheck(['ledger', 'validate', siPath, '--strict-files']);
    assert.equal(fcVal.status, 0, `source-index failed strict validate: ${fcVal.stdout}\n${fcVal.stderr}`);
    assert.deepEqual(fcVal.json.errors, []);
    assert.deepEqual(fcVal.json.warnings, []);
  }, { name: 'quali_wave2_from_quanti_where_slicing', runs: 30 });
});
