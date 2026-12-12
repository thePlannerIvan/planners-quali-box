/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/visual-smoke-shared.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [visual-smoke]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/visual-smoke-shared.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/visual-smoke-shared.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * Headless Chromium 视觉巡检共享原语（零强制 npm 锁文件依赖）。
 *
 * 供 planners-quali-box 与 planners-quanti-box 的 visual-smoke-core.mjs 共用：
 * - 多路径 Playwright Chromium 解析器（项目本地 / 全局 Node 前缀 / NODE_PATH / PLAYWRIGHT_MODULE_PATH）；
 * - 顶底双相位署名水印包围盒零压盖检测；
 * - 内联 SVG 文本越界裁切（4px 容限）、斜向/水平文本互撞、标注引导线穿字与全页重复 SVG ID 检测。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export async function loadPlaywrightChromium({ skillRootDir = null } = {}) {
  try {
    const mod = await import('playwright');
    const chromium = mod.chromium ?? mod.default?.chromium;
    if (chromium) return chromium;
  } catch {
    // Try explicit fallback resolution paths below.
  }

  const requireBases = [
    path.join(process.cwd(), 'package.json'),
    ...(skillRootDir ? [path.join(skillRootDir, 'package.json')] : []),
    ...(process.env.NODE_PATH
      ? process.env.NODE_PATH.split(path.delimiter).filter(Boolean).map((p) => path.join(p, '_'))
      : []),
    path.resolve(path.dirname(process.execPath), '../lib/node_modules/_'),
    path.resolve(path.dirname(process.execPath), '../../lib/node_modules/_'),
  ];
  for (const base of requireBases) {
    try {
      const req = createRequire(base);
      const pw = req('playwright');
      const chromium = pw?.chromium ?? pw?.default?.chromium;
      if (chromium) return chromium;
    } catch {
      // Try next candidate.
    }
  }

  const esmFallbacks = [
    path.resolve(process.execPath, '..', '..', 'lib', 'node_modules', 'playwright', 'index.mjs'),
    ...(process.env.PLAYWRIGHT_MODULE_PATH ? [process.env.PLAYWRIGHT_MODULE_PATH] : []),
  ];
  for (const candidate of esmFallbacks) {
    if (!candidate || !fs.existsSync(candidate)) continue;
    try {
      const mod = await import(pathToFileURL(candidate).href);
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return chromium;
    } catch {
      // Continue searching.
    }
  }

  return null;
}

export async function scanWatermarkOverlapsInPage(page, {
  watermarkSelector,
  candidateSelector,
  checkBottom = true,
  hitShape = 'quali',
} = {}) {
  const scanOnce = async (phase) => page.evaluate(({ tag, wmSel, candSel, shape }) => {
    const wm = document.querySelector(wmSel);
    if (!wm) return [];
    const wmCs = getComputedStyle(wm);
    if (wmCs.display === 'none' || wmCs.visibility === 'hidden' || parseFloat(wmCs.opacity) === 0) return [];
    const wr = wm.getBoundingClientRect();
    if (wr.width <= 0 || wr.height <= 0) return [];

    const candidates = document.querySelectorAll(candSel);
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
        if (shape === 'quanti') {
          hits.push({
            phase: tag,
            target: String(el.className || el.tagName.toLowerCase()),
            overlap_x: Math.round(ox),
            overlap_y: Math.round(oy),
          });
        } else {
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
    }
    return hits.slice(0, 8);
  }, { tag: phase, wmSel: watermarkSelector, candSel: candidateSelector, shape: hitShape });

  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  const topHits = await scanOnce('top');
  let bottomHits = [];
  if (checkBottom) {
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'instant' }));
    bottomHits = await scanOnce('bottom');
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  }
  return [...topHits, ...bottomHits].slice(0, 10);
}

export async function auditSvgGeometryAndDuplicateIdsInPage(page, {
  svgSelector,
  checkClip = true,
  checkCalloutCollisions = false,
} = {}) {
  return page.evaluate(({ selector, inspectClip, inspectCallouts }) => {
    const isObliqueRotation = (el) => {
      const tf = el.getAttribute('transform') || '';
      const m = tf.match(/rotate\(\s*([-+]?\d*\.?\d+)/i);
      if (!m) return false;
      const deg = Math.abs(parseFloat(m[1])) % 90;
      return deg > 1 && deg < 89;
    };

    const segHitsRect = (x1, y1, x2, y2, r) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      let t0 = 0;
      let t1 = 1;
      const checks = [[-dx, x1 - r.left], [dx, r.right - x1], [-dy, y1 - r.top], [dy, r.bottom - y1]];
      for (const [p, qv] of checks) {
        if (Math.abs(p) < 1e-9) {
          if (qv < 0) return false;
        } else {
          const ratio = qv / p;
          if (p < 0) {
            if (ratio > t1) return false;
            if (ratio > t0) t0 = ratio;
          } else {
            if (ratio < t0) return false;
            if (ratio < t1) t1 = ratio;
          }
        }
      }
      return t0 <= t1;
    };

    const items = [...document.querySelectorAll(selector)].map((svg, i) => {
      const sr = svg.getBoundingClientRect();
      const card = svg.closest('.chart-card');
      const vbParts = (svg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
      const viewBoxWidth = vbParts.length === 4 && Number.isFinite(vbParts[2]) && vbParts[2] > 0 ? vbParts[2] : 0;
      const renderedWidth = Number(sr.width.toFixed(1));
      const scale = viewBoxWidth > 0 ? Number((sr.width / viewBoxWidth).toFixed(3)) : 1;
      const upscaled = Boolean((viewBoxWidth > 0 && sr.width > viewBoxWidth + 1) || sr.width > 697);
      const marks = svg.querySelectorAll('rect,circle,polyline,line,path,polygon').length;
      const clippedTexts = [];
      const overlappingTexts = [];
      const calloutLineCollisions = [];

      if (inspectClip && sr.width > 0 && sr.height > 0) {
        const visibleTexts = [];
        const valueTexts = [];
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
          if (inspectCallouts && t.classList.contains('chart-value')) {
            valueTexts.push({ text: shortText, rect: tr });
          }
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
        if (inspectCallouts && valueTexts.length > 0) {
          const annotLines = svg.querySelectorAll('line.callout-line, line.leader-line, .editorial-callout line, line.annotation-line');
          for (const ln of annotLines) {
            const lcs = getComputedStyle(ln);
            if (lcs.display === 'none' || lcs.visibility === 'hidden' || parseFloat(lcs.opacity) === 0) continue;
            const lx1 = parseFloat(ln.getAttribute('x1'));
            const ly1 = parseFloat(ln.getAttribute('y1'));
            const lx2 = parseFloat(ln.getAttribute('x2'));
            const ly2 = parseFloat(ln.getAttribute('y2'));
            const ctm = typeof ln.getScreenCTM === 'function' ? ln.getScreenCTM() : null;
            let sx1;
            let sy1;
            let sx2;
            let sy2;
            if (ctm && Number.isFinite(lx1) && Number.isFinite(ly1) && Number.isFinite(lx2) && Number.isFinite(ly2)) {
              sx1 = ctm.a * lx1 + ctm.c * ly1 + ctm.e;
              sy1 = ctm.b * lx1 + ctm.d * ly1 + ctm.f;
              sx2 = ctm.a * lx2 + ctm.c * ly2 + ctm.e;
              sy2 = ctm.b * lx2 + ctm.d * ly2 + ctm.f;
            } else {
              const lr = ln.getBoundingClientRect();
              sx1 = lr.left;
              sy1 = lr.top;
              sx2 = lr.right;
              sy2 = lr.bottom;
            }
            const lineClass = ln.getAttribute('class') || 'line';
            for (const vt of valueTexts) {
              if (segHitsRect(sx1, sy1, sx2, sy2, vt.rect)) {
                calloutLineCollisions.push({
                  line_class: lineClass,
                  text: vt.text,
                });
              }
            }
          }
        }
      }

      return {
        i,
        diagram: svg.getAttribute('data-diagram') || 'unnamed',
        chart_type: card?.dataset.chartType || 'unknown',
        view_id: card?.dataset.viewId || `chart-${i + 1}`,
        viewbox_width: viewBoxWidth,
        rendered_width: renderedWidth,
        scale,
        upscaled,
        width: Math.round(sr.width),
        height: Math.round(sr.height),
        marks,
        clipped_texts: clippedTexts,
        overlapping_texts: overlappingTexts,
        callout_line_collisions: calloutLineCollisions,
      };
    });

    const duplicateSvgIds = [];
    if (inspectClip) {
      const idMap = new Map();
      for (const el of document.querySelectorAll('svg [id], svg[id]')) {
        const id = el.getAttribute('id');
        if (!id) continue;
        const entry = idMap.get(id) || { id, count: 0, tags: [] };
        entry.count += 1;
        entry.tags.push(el.tagName);
        idMap.set(id, entry);
      }
      for (const entry of idMap.values()) {
        if (entry.count > 1) duplicateSvgIds.push(entry);
      }
    }

    return {
      items,
      duplicate_svg_ids: duplicateSvgIds,
    };
  }, { selector: svgSelector, inspectClip: checkClip, inspectCallouts: checkCalloutCollisions });
}
