#!/usr/bin/env node
/**
 * Zero-dependency seeded property-based test suite for planners-quali-box.
 *
 * Covers Invariant Classes 6–9 (ADR-0019 / Ticket #06):
 *   6. Verbatim quote traceability & polarity-inversion immunity (ordered ellipsis, negation rejection,
 *      non-whitelisted bracket rejection, whitelisted redaction + verbatim bracket alignment)
 *   7. Single-pass `assembleReport` injection immunity ({{WATERMARK}}, {{REPORT_CONTENT}}, {{FOO}}, $$, $&)
 *   8. CSV/delimited parser round-trip invariance (\n, \r\n, \r, quotes, commas, Chinese text, duplicate-header & unclosed-quote rejection)
 *   9. Deterministic dual-format .md + .html byte/SHA-256 single-source equality + tamper rejection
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
import { CliExit } from './lib/cli-args.mjs';
import { parseDelimited } from './lib/ingest-core.mjs';
import { assembleReport, CANONICAL_WATERMARK, validateReportHtml } from './lib/report-assembly.mjs';
import { APPROVED_REDACTION_LABELS, validateEvidenceAgainstCorpus } from './validation-core.mjs';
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
