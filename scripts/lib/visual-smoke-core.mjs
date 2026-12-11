/**
 * ADR-0019 Sibling Sync Pair [visual-smoke]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/visual-smoke-core.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/visual-smoke-core.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 *
 * Single-session headless Chromium visual & DOM audit deep module (`quali.mjs visual-smoke`).
 *
 * Checks:
 *  - Desktop 1440x900 first screen (headline + >=3 short findings visible, paper-white hero & TOC
 *    retiring #111 dark hero slab & dark drawer, sticky left TOC rail non-overlapping with 2px
 *    #AE3A28 active scroll-spy indicator, native <details> collapsed by default & expandable on
 *    click, zero watermark bounding-box intersection at top & bottom, zero horizontal overflow,
 *    zero console/page errors, zero decorative border-left strips, artifact-version meta,
 *    canonical watermark, non-collapsed inline SVG method diagrams with zero clip/overlap/dup IDs)
 *  - Desktop 1120x900 breakpoint (sticky left TOC rail visible & non-overlapping, zero overflow,
 *    zero watermark overlap)
 *  - Focused method diagram PNG capture
 *  - Mobile 390x844 (TOC starts collapsed, top light toggle visible & functional, zero horizontal
 *    overflow both collapsed & expanded, zero watermark overlap)
 *  - Print (@media print TOC & toggle hidden, watermark visible with zero overlap, clean A4 PDF)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { cliFail, parseStrictArgs, strFlag } from './cli-args.mjs';

export const VISUAL_SMOKE_HELP = `用法：
  node quali.mjs visual-smoke <report.html> [output-dir] [选项]
  node quali.mjs visual-smoke --help

在单次无头 Chromium 会话中执行桌面（1440×900 与 1120×900 首屏、纸白左目录、折叠披露、
水印零重叠与方法主图）、移动（390×844）与打印（@media print + A4 PDF）自检并输出高清截图。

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

async function detectWatermarkOverlaps(page, { checkBottom = true } = {}) {
  const scanOnce = async (phase) => page.evaluate((tag) => {
    const wm = document.querySelector('.watermark');
    if (!wm) return [];
    const wmCs = getComputedStyle(wm);
    if (wmCs.display === 'none' || wmCs.visibility === 'hidden' || parseFloat(wmCs.opacity) === 0) return [];
    const wr = wm.getBoundingClientRect();
    if (wr.width <= 0 || wr.height <= 0) return [];

    const candidates = document.querySelectorAll(
      'header, header h1, header p, main section, main article, main h2, main h3, main p, main li, main table, main .diagram-frame, main summary, footer, .report-foot',
    );
    const hits = [];
    for (const el of candidates) {
      if (el === wm || el.contains(wm) || wm.contains(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails && !el.closest('summary')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const ox = Math.min(wr.right, r.right) - Math.max(wr.left, r.left);
      const oy = Math.min(wr.bottom, r.bottom) - Math.max(wr.top, r.top);
      if (ox > 1 && oy > 1) {
        hits.push({
          phase: tag,
          tag: el.tagName,
          id: el.id || '',
          className: String(el.className || ''),
          overlap_x: Math.round(ox),
          overlap_y: Math.round(oy),
        });
      }
    }
    return hits.slice(0, 8);
  }, phase);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const topHits = await scanOnce('top');
  let bottomHits = [];
  if (checkBottom) {
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    bottomHits = await scanOnce('bottom');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  }
  return [...topHits, ...bottomHits].slice(0, 10);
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
      const nav = document.querySelector('.report-nav');
      const navToggle = document.querySelector('.nav-toggle');
      const mainEl = document.querySelector('main');
      const artifactMeta = document.querySelector('meta[name="artifact-version"]');

      const parseColorLightness = (colorStr) => {
        const s = String(colorStr || '').trim().toLowerCase();
        if (!s || s === 'transparent') return { transparent: true, luma: 1 };
        const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
        if (!m) return { transparent: false, luma: 1 };
        const alpha = m[4] === undefined ? 1 : parseFloat(m[4]);
        if (alpha <= 0.05) return { transparent: true, luma: 1 };
        const r = parseFloat(m[1]);
        const g = parseFloat(m[2]);
        const b = parseFloat(m[3]);
        return { transparent: false, luma: (0.299 * r + 0.587 * g + 0.114 * b) / 255 };
      };

      const isLightOrTransparent = (el) => {
        if (!el) return false;
        const info = parseColorLightness(getComputedStyle(el).backgroundColor);
        return info.transparent || info.luma >= 0.85;
      };

      const visibleFirstScreen = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= 905;
      };

      const navCs = nav ? getComputedStyle(nav) : null;
      const navRect = nav ? nav.getBoundingClientRect() : null;
      const mainRect = mainEl ? mainEl.getBoundingClientRect() : null;
      const tocLinks = nav ? [...nav.querySelectorAll('a[href^="#"]')] : [];
      const numberedTocLinks = tocLinks.filter((a) => /^\d{2}/.test((a.textContent || '').trim()));
      const activeTocLink = tocLinks.find((a) => a.classList.contains('is-active') || a.getAttribute('aria-current') === 'true') || null;
      let tocIndicatorValid = false;
      if (activeTocLink) {
        const beforeCs = getComputedStyle(activeTocLink, '::before');
        const bw = parseFloat(beforeCs.width) || 0;
        const bg = String(beforeCs.backgroundColor || '').replace(/\s+/g, '');
        tocIndicatorValid = bw >= 1.8 && bw <= 2.5 && bg === 'rgb(174,58,40)';
      }

      const allDetails = [...document.querySelectorAll('details')];
      const detailsCollapsedDefault = allDetails.length > 0 && allDetails.every((d) => !d.open);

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
        hero_not_dark_slab: isLightOrTransparent(answer),
        toc_not_dark_drawer: isLightOrTransparent(nav),
        toc_rail_visible_desktop: Boolean(nav && navCs && navCs.display !== 'none' && navRect && navRect.width >= 140 && navRect.height >= 80),
        toc_rail_sticky: Boolean(navCs && navCs.position === 'sticky'),
        toc_rail_non_overlapping: Boolean(navRect && mainRect && navRect.right <= mainRect.left + 1),
        toc_links_count: tocLinks.length,
        toc_links_numbered: numberedTocLinks.length,
        toc_active_indicator_valid: tocIndicatorValid,
        details_count: allDetails.length,
        details_collapsed_default: detailsCollapsedDefault,
        watermark_present: Boolean(watermark && watermark.textContent?.trim()),
        nav_toggle_present: Boolean(navToggle),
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

    // Check watermark zero-overlap on Desktop 1440x900 (top and scrolled bottom)
    audit.watermark_overlaps_desktop = await detectWatermarkOverlaps(desktop, { checkBottom: true });

    // Verify clicking a lower TOC anchor updates active link & 2px #AE3A28 indicator
    let tocClickCheck = false;
    const tocLocators = desktop.locator('.report-nav a[href^="#"]');
    const tocCount = await tocLocators.count();
    if (tocCount >= 2) {
      await tocLocators.last().click();
      tocClickCheck = await desktop.evaluate(() => {
        const links = [...document.querySelectorAll('.report-nav a[href^="#"]')];
        const target = links[links.length - 1];
        if (!target) return false;
        const isActive = target.classList.contains('is-active') && target.getAttribute('aria-current') === 'true';
        const beforeCs = getComputedStyle(target, '::before');
        const bw = parseFloat(beforeCs.width) || 0;
        const bg = String(beforeCs.backgroundColor || '').replace(/\s+/g, '');
        return isActive && bw >= 1.8 && bw <= 2.5 && bg === 'rgb(174,58,40)';
      });
      await tocLocators.first().click();
      await desktop.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    }
    audit.toc_click_updates_active = tocClickCheck;

    // Verify native <details> disclosure expands on click and collapses cleanly
    let detailsExpandable = false;
    const firstSummary = desktop.locator('details > summary').first();
    if ((await firstSummary.count()) > 0) {
      await firstSummary.scrollIntoViewIfNeeded();
      await firstSummary.click();
      const opened = await desktop.evaluate(() => {
        const d = document.querySelector('details');
        return Boolean(d && d.open);
      });
      await firstSummary.click();
      const closedAgain = await desktop.evaluate(() => {
        const d = document.querySelector('details');
        return Boolean(d && !d.open);
      });
      detailsExpandable = opened && closedAgain;
      await desktop.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    }
    audit.details_expandable = detailsExpandable;

    // Capture focused method structural diagram section AFTER first-screen evaluation
    if (captureScreenshots) {
      const methodLocator = desktop.locator('section[id^="method-"]').first();
      const diagramPng = path.join(outputDir, `${prefix}-method-diagram.png`);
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
      await desktop.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    }

    // Desktop 1120x900 breakpoint audit (sticky left TOC still visible & non-overlapping, zero overflow, zero watermark overlap)
    await desktop.setViewportSize({ width: 1120, height: 900 });
    const bp1120 = await desktop.evaluate(() => {
      const nav = document.querySelector('.report-nav');
      const mainEl = document.querySelector('main');
      const navCs = nav ? getComputedStyle(nav) : null;
      const nr = nav ? nav.getBoundingClientRect() : null;
      const mr = mainEl ? mainEl.getBoundingClientRect() : null;
      return {
        toc_visible: Boolean(nav && navCs && navCs.display !== 'none' && nr && nr.width >= 140 && mr && nr.right <= mr.left + 1),
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      };
    });
    audit.desktop_1120_toc_visible = bp1120.toc_visible;
    audit.desktop_1120_overflow = bp1120.overflow;
    audit.watermark_overlaps_desktop_1120 = await detectWatermarkOverlaps(desktop, { checkBottom: true });

    // Restore 1440x900 for print media audit & PDF
    await desktop.setViewportSize({ width: 1440, height: 900 });
    await desktop.emulateMedia({ media: 'print' });
    const printAudit = await desktop.evaluate(() => {
      const nav = document.querySelector('.report-nav');
      const toggle = document.querySelector('.nav-toggle');
      const mobileBar = document.querySelector('.toc-mobile-bar');
      const wm = document.querySelector('.watermark');
      const wr = wm ? wm.getBoundingClientRect() : null;
      return {
        nav_hidden_in_print: nav ? getComputedStyle(nav).display === 'none' : true,
        toggle_hidden_in_print: (toggle ? getComputedStyle(toggle).display === 'none' : true)
          || (mobileBar ? getComputedStyle(mobileBar).display === 'none' : false),
        watermark_visible_in_print: Boolean(wm && getComputedStyle(wm).display !== 'none' && wr && wr.width > 0 && wr.height > 0),
      };
    });
    printAudit.watermark_overlaps = await detectWatermarkOverlaps(desktop, { checkBottom: false });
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

    const mobileInitial = await mobile.evaluate(() => {
      const nav = document.querySelector('.report-nav');
      const toggle = document.querySelector('#navToggle');
      const tr = toggle ? toggle.getBoundingClientRect() : null;
      return {
        nav_closed_default: Boolean(!document.body.classList.contains('nav-open') && (!nav || getComputedStyle(nav).display === 'none')),
        toggle_visible: Boolean(toggle && tr && tr.width > 0 && tr.height > 0),
        horizontal_overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      };
    });
    audit.mobile_nav_closed_default = mobileInitial.nav_closed_default;
    audit.mobile_horizontal_overflow = mobileInitial.horizontal_overflow;
    audit.watermark_overlaps_mobile = await detectWatermarkOverlaps(mobile, { checkBottom: true });

    // Exercise mobile top toggle open -> check zero overflow & light panel -> close
    let mobileToggleWorks = false;
    if (mobileInitial.toggle_visible) {
      await mobile.click('#navToggle');
      const openedState = await mobile.evaluate(() => {
        const nav = document.querySelector('.report-nav');
        const toggle = document.querySelector('#navToggle');
        const navVisible = Boolean(nav && getComputedStyle(nav).display !== 'none' && nav.getBoundingClientRect().height > 40);
        const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
        return {
          opened: navVisible && toggle?.getAttribute('aria-expanded') === 'true' && document.body.classList.contains('nav-open'),
          overflow,
        };
      });
      await mobile.click('#navToggle');
      const closedState = await mobile.evaluate(() => {
        const nav = document.querySelector('.report-nav');
        const toggle = document.querySelector('#navToggle');
        return Boolean(toggle?.getAttribute('aria-expanded') === 'false' && (!nav || getComputedStyle(nav).display === 'none'));
      });
      mobileToggleWorks = openedState.opened && !openedState.overflow && closedState;
      if (openedState.overflow) audit.mobile_horizontal_overflow = true;
    }
    audit.mobile_toc_toggle_works = mobileToggleWorks;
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
  if (!audit.hero_not_dark_slab) failures.push('retired dark/black hero slab detected on #answer');
  if (!audit.toc_not_dark_drawer) failures.push('retired dark TOC drawer detected on .report-nav');
  if (!audit.toc_rail_visible_desktop || !audit.toc_rail_sticky || !audit.toc_rail_non_overlapping) {
    failures.push('desktop sticky paper-white left TOC rail missing, not sticky, or overlapping main column');
  }
  if (audit.toc_links_numbered < 3 || !audit.toc_active_indicator_valid || !audit.toc_click_updates_active) {
    failures.push('desktop left TOC numbered links or 2px #AE3A28 active scroll-spy indicator failed');
  }
  if (!audit.desktop_1120_toc_visible || audit.desktop_1120_overflow) {
    failures.push('1120px desktop breakpoint failed sticky TOC visibility or zero-overflow check');
  }
  if (!audit.details_collapsed_default || !audit.details_expandable) {
    failures.push('progressive disclosure <details> must start collapsed and expand on click');
  }
  if (!audit.watermark_present) failures.push('missing watermark');
  if (audit.watermark_overlaps_desktop?.length) {
    failures.push(`desktop 1440px watermark overlap detected (${audit.watermark_overlaps_desktop.length})`);
  }
  if (audit.watermark_overlaps_desktop_1120?.length) {
    failures.push(`desktop 1120px watermark overlap detected (${audit.watermark_overlaps_desktop_1120.length})`);
  }
  if (audit.watermark_overlaps_mobile?.length) {
    failures.push(`mobile 390px watermark overlap detected (${audit.watermark_overlaps_mobile.length})`);
  }
  if (!audit.nav_toggle_present || !audit.mobile_toc_toggle_works) {
    failures.push('mobile top TOC toggle missing or non-functional');
  }
  if (!audit.artifact_version_present) failures.push('missing <meta name="artifact-version">');
  if (audit.external_dependencies.length) failures.push(`external dependencies found: ${audit.external_dependencies.join(', ')}`);
  if (audit.unresolved_token) failures.push(`unresolved output token found: ${audit.unresolved_token}`);
  if (audit.horizontal_overflow) failures.push('desktop page has horizontal overflow');
  if (audit.mobile_horizontal_overflow) failures.push('mobile 390px page has horizontal overflow');
  if (!audit.mobile_nav_closed_default) failures.push('mobile navigation should default to collapsed');
  if (!audit.print?.nav_hidden_in_print || !audit.print?.toggle_hidden_in_print || !audit.print?.watermark_visible_in_print) {
    failures.push('print layout check failed (TOC/toggle must hide, watermark must stay visible)');
  }
  if (audit.print?.watermark_overlaps?.length) {
    failures.push(`print watermark overlap detected (${audit.print.watermark_overlaps.length})`);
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
