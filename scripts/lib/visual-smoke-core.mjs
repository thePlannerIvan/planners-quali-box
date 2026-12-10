/**
 * ADR-0019 Sibling Sync Pair [visual-smoke]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/visual-smoke-core.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/visual-smoke-core.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 *
 * Single-session headless Chromium visual & DOM audit deep module (`quali.mjs visual-smoke`).
 *
 * Checks:
 *  - Desktop 1440x900 first screen (headline + >=3 short findings visible, zero horizontal overflow
 *    both nav-open and nav-closed, zero console/page errors, zero decorative border-left strips,
 *    artifact-version meta, canonical watermark, non-collapsed inline SVG method diagrams)
 *  - Focused method diagram PNG capture
 *  - Mobile 390x844 (nav starts collapsed, zero horizontal overflow)
 *  - Print (@media print nav hidden, watermark visible, clean A4 PDF output)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { cliFail, parseStrictArgs, strFlag } from './cli-args.mjs';

export const VISUAL_SMOKE_HELP = `用法：
  node quali.mjs visual-smoke <report.html> [output-dir] [选项]
  node quali.mjs visual-smoke --help

在单次无头 Chromium 会话中执行桌面（1440×900 首屏与方法主图）、移动（390×844）
与打印（@media print + A4 PDF）DOM/溢出/水印/占位符/控制台零错自检并输出高清截图。

选项：
  --out <dir>            指定截图与 report-review.json 输出目录（默认与报告同目录）
  --prefix <name>        输出文件名前缀（默认 report）
  --scale <1|2>          截图清晰度倍率（默认 2）
  --print-png            同时输出打印介质视图截图（<prefix>-print.png）
  --no-pdf               跳过 PDF 导出（仅输出 PNG 与 JSON 审计）
`;

async function loadPlaywright() {
  const globalPrefixEntry = path.resolve(
    process.execPath,
    '..',
    '..',
    'lib',
    'node_modules',
    'playwright',
    'index.mjs',
  );
  const attempts = [
    () => import('playwright'),
    async () => {
      const requireFromCwd = createRequire(path.join(process.cwd(), 'package.json'));
      return import(pathToFileURL(requireFromCwd.resolve('playwright')).href);
    },
    async () => {
      if (!fs.existsSync(globalPrefixEntry)) throw new Error('missing global prefix playwright');
      return import(pathToFileURL(globalPrefixEntry).href);
    },
    async () => {
      const envPath = process.env.PLAYWRIGHT_MODULE_PATH;
      if (!envPath || !fs.existsSync(envPath)) throw new Error('missing PLAYWRIGHT_MODULE_PATH');
      return import(pathToFileURL(envPath).href);
    },
  ];
  for (const attempt of attempts) {
    try {
      const mod = await attempt();
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return chromium;
    } catch {
      // try next resolver
    }
  }
  throw new Error(
    'Playwright is unavailable. Install playwright in the current workspace or global Node prefix, or set PLAYWRIGHT_MODULE_PATH.',
  );
}

async function auditQualiReportWithBrowser(browser, {
  htmlPath,
  outputDir,
  prefix = 'report',
  deviceScaleFactor = 2,
  emitPrintPng = false,
  skipPdf = false,
  captureScreenshots = true,
}) {
  fs.mkdirSync(outputDir, { recursive: true });
  const fileUrl = pathToFileURL(htmlPath).href;
  const failures = [];
  const consoleErrors = [];
  const pageErrors = [];
  let audit = {};
  const artifacts = {};

  const desktop = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor,
  });
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor,
  });

  try {
    desktop.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    desktop.on('pageerror', (err) => {
      pageErrors.push(String(err?.message || err));
    });

    await desktop.goto(fileUrl, { waitUntil: 'load' });
    await desktop.evaluate(() => document.fonts?.ready);
    if (captureScreenshots) {
      const desktopPng = path.join(outputDir, `${prefix}-desktop.png`);
      await desktop.screenshot({ path: desktopPng, fullPage: false });
      artifacts.desktop_png = desktopPng;
    }

    audit = await desktop.evaluate(() => {
      const answer = document.querySelector('#answer');
      const headline = document.querySelector('#answer .decision-headline');
      const findings = [...document.querySelectorAll('#answer .decision-list > *')];
      const watermark = document.querySelector('.watermark');
      const navToggle = document.querySelector('.nav-toggle');
      const artifactMeta = document.querySelector('meta[name="artifact-version"]');

      const visibleFirstScreen = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= 905;
      };

      const bodyText = document.body.innerText || '';
      const unresolvedMatch = bodyText.match(/\{\{[A-Z0-9_]+\}\}|\bNaN\b|\bInfinity\b|\bundefined\b|\[object Object\]/);

      const isObliqueRotation = (el) => {
        const tf = el.getAttribute('transform') || '';
        const m = tf.match(/rotate\(\s*([-+]?\d*\.?\d+)/i);
        if (!m) return false;
        const deg = Math.abs(parseFloat(m[1])) % 90;
        return deg > 1 && deg < 89;
      };

      const svgDiagrams = [...document.querySelectorAll('svg.method-svg')].map((svg) => {
        const sr = svg.getBoundingClientRect();
        const marks = svg.querySelectorAll('rect,circle,path,line,polygon,polyline').length;
        const clippedTexts = [];
        const overlappingTexts = [];
        if (sr.width > 0 && sr.height > 0) {
          const visibleTexts = [];
          for (const t of svg.querySelectorAll('text')) {
            const content = (t.textContent || '').trim();
            if (!content) continue;
            const cs = getComputedStyle(t);
            if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
            const tr = t.getBoundingClientRect();
            if (tr.width <= 0 || tr.height <= 0) continue;
            const shortText = content.slice(0, 32);
            visibleTexts.push({
              text: shortText,
              rect: tr,
              oblique: isObliqueRotation(t),
            });
            if (tr.left < sr.left - 4 || tr.right > sr.right + 4 || tr.top < sr.top - 4 || tr.bottom > sr.bottom + 4) {
              clippedTexts.push({
                text: shortText,
                left_diff: Math.round(tr.left - sr.left),
                right_diff: Math.round(tr.right - sr.right),
                top_diff: Math.round(tr.top - sr.top),
                bottom_diff: Math.round(tr.bottom - sr.bottom),
              });
            }
          }
          for (let aIdx = 0; aIdx < visibleTexts.length; aIdx += 1) {
            for (let bIdx = aIdx + 1; bIdx < visibleTexts.length; bIdx += 1) {
              const ta = visibleTexts[aIdx];
              const tb = visibleTexts[bIdx];
              const overlapX = Math.min(ta.rect.right, tb.rect.right) - Math.max(ta.rect.left, tb.rect.left);
              const overlapY = Math.min(ta.rect.bottom, tb.rect.bottom) - Math.max(ta.rect.top, tb.rect.top);
              const minOverlap = ta.oblique && tb.oblique ? 10 : 2;
              if (overlapX > minOverlap && overlapY > minOverlap) {
                overlappingTexts.push({
                  a: ta.text,
                  b: tb.text,
                  overlap_x: Math.round(overlapX),
                  overlap_y: Math.round(overlapY),
                });
              }
            }
          }
        }
        return {
          diagram: svg.getAttribute('data-diagram') || 'unnamed',
          width: Math.round(sr.width),
          height: Math.round(sr.height),
          marks,
          clipped_texts: clippedTexts,
          overlapping_texts: overlappingTexts,
        };
      });

      const duplicateSvgIds = [];
      const svgIdMap = new Map();
      for (const el of document.querySelectorAll('svg [id], svg[id]')) {
        const id = el.getAttribute('id');
        if (!id) continue;
        const entry = svgIdMap.get(id) || { id, count: 0, tags: [] };
        entry.count += 1;
        entry.tags.push(el.tagName);
        svgIdMap.set(id, entry);
      }
      for (const entry of svgIdMap.values()) {
        if (entry.count > 1) duplicateSvgIds.push(entry);
      }

      // Detect decorative border-left accent strips (border-left >= 2px without matching top/right/bottom)
      const borderLeftViolations = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el instanceof SVGElement) continue;
        const cs = getComputedStyle(el);
        const bl = parseFloat(cs.borderLeftWidth) || 0;
        const bt = parseFloat(cs.borderTopWidth) || 0;
        const br = parseFloat(cs.borderRightWidth) || 0;
        if (bl >= 2 && bt < 1 && br < 1 && cs.borderLeftStyle !== 'none') {
          borderLeftViolations.push({
            tag: el.tagName,
            className: String(el.className || ''),
          });
        }
      }

      const overflowing = [...document.querySelectorAll('body *')]
        .filter((el) => {
          if (el instanceof SVGElement) return false;
          const cs = getComputedStyle(el);
          if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return false;
          return el.scrollWidth > el.clientWidth + 3;
        })
        .slice(0, 10)
        .map((el) => ({
          tag: el.tagName,
          className: String(el.className || ''),
          id: el.id || '',
          overflow: Math.round(el.scrollWidth - el.clientWidth),
        }));

      return {
        title: document.title,
        method: document.body.getAttribute('data-method') || null,
        answer_present: Boolean(answer),
        headline_visible: visibleFirstScreen(headline),
        visible_short_findings: findings.filter(visibleFirstScreen).length,
        total_short_findings: findings.length,
        watermark_present: Boolean(watermark && watermark.textContent?.trim()),
        nav_toggle_present: Boolean(navToggle),
        desktop_nav_open_default: document.body.classList.contains('nav-open'),
        artifact_version_present: Boolean(artifactMeta && /^[a-f0-9]{16,64}$/.test(artifactMeta.content || '')),
        external_dependencies: [...document.querySelectorAll('script[src],link[href],iframe[src]')]
          .map((el) => el.getAttribute('src') || el.getAttribute('href') || '')
          .filter((value) => /^https?:/i.test(value)),
        unresolved_token: unresolvedMatch ? unresolvedMatch[0] : null,
        svg_diagrams: svgDiagrams,
        duplicate_svg_ids: duplicateSvgIds,
        border_left_violations: borderLeftViolations,
        horizontal_overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        overflowing_elements: overflowing,
      };
    });

    // Capture focused method structural diagram section AFTER first-screen evaluation
    // Temporarily hide fixed watermark ONLY during the element crop so it doesn't clip across a diagram corner
    if (captureScreenshots) {
      const methodLocator = desktop.locator('section[id^="method-"]').first();
      const diagramPng = path.join(outputDir, `${prefix}-method-diagram.png`);
      await desktop.evaluate(() => {
        const wm = document.querySelector('.watermark');
        if (wm) wm.style.visibility = 'hidden';
      });
      if ((await methodLocator.count()) > 0) {
        await methodLocator.scrollIntoViewIfNeeded();
        await methodLocator.screenshot({ path: diagramPng });
        artifacts.method_diagram_png = diagramPng;
      } else {
        const fallbackFrame = desktop.locator('.diagram-frame').first();
        if ((await fallbackFrame.count()) > 0) {
          await fallbackFrame.scrollIntoViewIfNeeded();
          await fallbackFrame.screenshot({ path: diagramPng });
          artifacts.method_diagram_png = diagramPng;
        }
      }
      await desktop.evaluate(() => {
        const wm = document.querySelector('.watermark');
        if (wm) wm.style.visibility = '';
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
    }

    // Toggle nav closed and verify no overflow in collapsed desktop state either
    await desktop.click('#navToggle');
    const navClosedOverflow = await desktop.evaluate(() => ({
      nav_open_after_toggle: document.body.classList.contains('nav-open'),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    }));
    audit.nav_toggle_works = navClosedOverflow.nav_open_after_toggle === false;
    audit.desktop_collapsed_overflow = navClosedOverflow.overflow;

    // Print media audit & PDF
    await desktop.emulateMedia({ media: 'print' });
    const printAudit = await desktop.evaluate(() => {
      const nav = document.querySelector('.report-nav');
      const toggle = document.querySelector('.nav-toggle');
      const wm = document.querySelector('.watermark');
      return {
        nav_hidden_in_print: nav ? getComputedStyle(nav).display === 'none' : true,
        toggle_hidden_in_print: toggle ? getComputedStyle(toggle).display === 'none' : true,
        watermark_visible_in_print: wm ? getComputedStyle(wm).display !== 'none' : false,
      };
    });
    audit.print = printAudit;

    if (captureScreenshots && emitPrintPng) {
      const printPng = path.join(outputDir, `${prefix}-print.png`);
      await desktop.screenshot({ path: printPng, fullPage: false });
      artifacts.print_png = printPng;
    }
    if (!skipPdf) {
      const printPdf = path.join(outputDir, `${prefix}-print.pdf`);
      await desktop.pdf({ path: printPdf, format: 'A4', printBackground: true });
      artifacts.print_pdf = printPdf;
    }

    // Mobile 390x844 audit
    mobile.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[mobile] ${msg.text()}`);
    });
    mobile.on('pageerror', (err) => {
      pageErrors.push(`[mobile] ${String(err?.message || err)}`);
    });
    await mobile.goto(fileUrl, { waitUntil: 'load' });
    if (captureScreenshots) {
      const mobilePng = path.join(outputDir, `${prefix}-mobile.png`);
      await mobile.screenshot({ path: mobilePng, fullPage: false });
      artifacts.mobile_png = mobilePng;
    }

    const mobileEval = await mobile.evaluate(() => ({
      nav_closed_default: !document.body.classList.contains('nav-open'),
      horizontal_overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    }));
    audit.mobile_nav_closed_default = mobileEval.nav_closed_default;
    audit.mobile_horizontal_overflow = mobileEval.horizontal_overflow;
  } finally {
    await desktop.close();
    await mobile.close();
  }

  audit.console_errors = consoleErrors;
  audit.page_errors = pageErrors;

  if (!audit.answer_present) failures.push('missing #answer');
  if (!audit.headline_visible) failures.push('answer headline is not visible in 1440x900 first screen');
  const minExpected = Math.min(3, audit.total_short_findings || 3);
  if (audit.visible_short_findings < minExpected) {
    failures.push(`fewer than ${minExpected} short findings visible in 1440x900 first screen (got ${audit.visible_short_findings})`);
  }
  if (!audit.watermark_present) failures.push('missing watermark');
  if (!audit.nav_toggle_present || !audit.nav_toggle_works) failures.push('nav toggle missing or non-functional');
  if (!audit.artifact_version_present) failures.push('missing <meta name="artifact-version">');
  if (audit.external_dependencies.length) failures.push(`external dependencies found: ${audit.external_dependencies.join(', ')}`);
  if (audit.unresolved_token) failures.push(`unresolved output token found: ${audit.unresolved_token}`);
  if (audit.horizontal_overflow || audit.desktop_collapsed_overflow) failures.push('desktop page has horizontal overflow');
  if (audit.mobile_horizontal_overflow) failures.push('mobile 390px page has horizontal overflow');
  if (!audit.mobile_nav_closed_default) failures.push('mobile navigation should default to collapsed');
  if (!audit.print?.nav_hidden_in_print || !audit.print?.watermark_visible_in_print) {
    failures.push('print layout check failed (nav must hide, watermark must stay visible)');
  }
  if (audit.border_left_violations.length) {
    failures.push(`decorative border-left violations found (${audit.border_left_violations.length})`);
  }
  if (audit.svg_diagrams.some((d) => d.width < 200 || d.height < 70 || d.marks === 0)) {
    failures.push('collapsed or empty method SVG diagram detected');
  }
  for (const d of audit.svg_diagrams) {
    if (d.clipped_texts?.length) {
      failures.push(`diagram ${d.diagram} has clipped SVG labels: ${d.clipped_texts.map((x) => `${x.text}(L:${x.left_diff},R:${x.right_diff},T:${x.top_diff},B:${x.bottom_diff})`).join(', ')}`);
    }
    if (d.overlapping_texts?.length) {
      failures.push(`diagram ${d.diagram} has overlapping SVG labels: ${d.overlapping_texts.map((x) => `"${x.a}"×"${x.b}"(${x.overlap_x}x${x.overlap_y}px)`).join(', ')}`);
    }
  }
  if (audit.duplicate_svg_ids?.length) {
    failures.push(`duplicate SVG element IDs: ${audit.duplicate_svg_ids.map((d) => `${d.id}×${d.count}`).join(', ')}`);
  }
  if (consoleErrors.length) failures.push(`console errors: ${consoleErrors.join(' | ')}`);
  if (pageErrors.length) failures.push(`page errors: ${pageErrors.join(' | ')}`);

  const reviewPath = path.join(outputDir, `${prefix}-review.json`);
  const result = {
    report: htmlPath,
    checked_at: new Date().toISOString(),
    artifacts,
    audit,
    failures,
    status: failures.length ? 'FAIL' : 'PASS',
  };
  fs.writeFileSync(reviewPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  return { reviewPath, result };
}

export async function runVisualSmokeBatch(targets, {
  deviceScaleFactor = 2,
  emitPrintPng = false,
  skipPdf = true,
  captureScreenshots = true,
} = {}) {
  const chromium = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const target of targets) {
      const htmlPath = path.resolve(target.htmlPath);
      if (!fs.existsSync(htmlPath)) {
        throw new Error(`找不到报告文件：${htmlPath}`);
      }
      const outputDir = path.resolve(target.outputDir ?? path.dirname(htmlPath));
      const { reviewPath, result } = await auditQualiReportWithBrowser(browser, {
        htmlPath,
        outputDir,
        prefix: target.prefix ?? 'report',
        deviceScaleFactor,
        emitPrintPng,
        skipPdf: target.skipPdf ?? skipPdf,
        captureScreenshots: target.captureScreenshots ?? captureScreenshots,
      });
      results.push({ id: target.id ?? path.basename(path.dirname(htmlPath)), reviewPath, ...result });
    }
  } finally {
    await browser.close();
  }
  return results;
}

export async function runVisualSmokeCommand(argv) {
  const parsed = parseStrictArgs(argv, {
    booleans: ['--print-png', '--no-pdf'],
    values: ['--out', '--prefix', '--scale'],
  });
  if (parsed.help) return { code: 0, stdout: VISUAL_SMOKE_HELP.trimEnd() };

  const htmlArg = parsed.positionals[0];
  if (!htmlArg) {
    cliFail('用法：node quali.mjs visual-smoke <report.html> [output-dir] [--prefix <name>] [--print-png]');
  }

  const htmlPath = path.resolve(htmlArg);
  if (!fs.existsSync(htmlPath)) {
    cliFail(`找不到报告文件：${htmlPath}`, 2);
  }
  const outputDirArg = strFlag(parsed.flags, '--out') ?? parsed.positionals[1];
  const outputDir = path.resolve(outputDirArg ?? path.dirname(htmlPath));
  const prefix = strFlag(parsed.flags, '--prefix') ?? 'report';
  const scaleRaw = Number(strFlag(parsed.flags, '--scale') ?? '2');
  const deviceScaleFactor = Number.isFinite(scaleRaw) && scaleRaw >= 1 && scaleRaw <= 3 ? scaleRaw : 2;
  const emitPrintPng = Boolean(parsed.flags['--print-png']);
  const skipPdf = Boolean(parsed.flags['--no-pdf']);

  const chromium = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  let reviewPath;
  let result;
  try {
    ({ reviewPath, result } = await auditQualiReportWithBrowser(browser, {
      htmlPath,
      outputDir,
      prefix,
      deviceScaleFactor,
      emitPrintPng,
      skipPdf,
      captureScreenshots: true,
    }));
  } finally {
    await browser.close();
  }

  if (result.failures.length) {
    return {
      code: 1,
      stdout: JSON.stringify(result, null, 2),
      stderr: result.failures.map((item) => `FAIL ${item}`).join('\n'),
    };
  }
  return {
    code: 0,
    stdout: JSON.stringify({
      ok: true,
      command: 'visual-smoke',
      status: 'PASS',
      review_json: reviewPath,
      artifacts: result.artifacts,
    }, null, 2),
  };
}
