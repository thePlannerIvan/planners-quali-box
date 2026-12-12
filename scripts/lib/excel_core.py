# AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
# Canonical source in skills library: _shared/primitives/excel_core.py (sync via _maintenance/sync-shared-primitives.mjs)
# ADR-0019 Sibling Sync Pair [excel-reader]:
#   - 01-data-analysis/planners-quali-box/scripts/lib/excel_core.py
#   - 01-data-analysis/planners-quanti-box/scripts/lib/excel_core.py
# Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
"""Shared lightweight Excel workbook cell/row streaming primitives.

Zero heavy ML dependencies: uses optional `openpyxl(read_only=True, data_only=True)`
for `.xlsx`/`.xlsm` and optional `xlrd(on_demand=True)` for legacy `.xls`,
enforcing unified 1-based `--header-row` validation, deterministic integer-float
cell serialization, and embedded-newline preservation.
"""
from __future__ import annotations

import datetime as dt
import math
import re
import sys
from pathlib import Path

PREVIEW_ROWS = 25
SUPPORTED_XLSX_EXTS = (".xlsx", ".xlsm", ".xltx", ".xltm")
SUPPORTED_XLS_EXTS = (".xls",)

METADATA_RE = re.compile(
    r"(?:导出时间|导出日期|制表人|数据口径|统计周期|报表说明|单位[:：]|[:：]\s*\S+)"
)


def is_empty_cell(val) -> bool:
    if val is None:
        return True
    if isinstance(val, str) and val.strip() == "":
        return True
    return False


def trim_trailing_empty(row: list) -> list:
    end = len(row)
    while end > 0 and is_empty_cell(row[end - 1]):
        end -= 1
    return row[:end]


def serialize_cell(val, *, strip_strings: bool = False):
    if val is None:
        return ""
    if isinstance(val, bool):
        return val
    if isinstance(val, dt.datetime):
        if val.hour == 0 and val.minute == 0 and val.second == 0 and val.microsecond == 0:
            return val.strftime("%Y-%m-%d")
        return val.strftime("%Y-%m-%dT%H:%M:%S")
    if isinstance(val, dt.date):
        return val.strftime("%Y-%m-%d")
    if isinstance(val, dt.time):
        return val.isoformat()
    if isinstance(val, float):
        if math.isnan(val) or math.isinf(val):
            return ""
        if val.is_integer():
            return int(val)
        return val
    if isinstance(val, int):
        return val
    if strip_strings:
        return str(val).strip()
    return val


def is_header_label_cell(val) -> bool:
    if is_empty_cell(val):
        return False
    if isinstance(val, (bool, int, float, dt.date, dt.datetime)):
        return False
    s = str(val).strip()
    if not s or len(s) > 64:
        return False
    if METADATA_RE.search(s):
        return False
    if re.fullmatch(r"[-+]?[\d,]+(?:\.\d+)?%?", s):
        return False
    return True


def is_data_like_cell(val) -> bool:
    if is_empty_cell(val):
        return False
    if isinstance(val, (bool, int, float, dt.date, dt.datetime)):
        return True
    s = str(val).strip()
    return bool(re.search(r"\d", s))


def detect_header_row(preview_rows: list[list]) -> tuple[int | None, str]:
    """Return 1-based header row number (or None for empty sheet) and reason."""
    preview = preview_rows[:PREVIEW_ROWS]
    if not preview:
        return None, "empty sheet"

    non_empty_counts = [sum(1 for c in r if not is_empty_cell(c)) for r in preview]
    max_cols = max(non_empty_counts) if non_empty_counts else 0
    if max_cols == 0:
        return None, "sheet contains only empty cells"

    min_cols = 1 if max_cols == 1 else max(2, math.ceil(max_cols * 0.6))
    best_idx = None
    best_score = -1e9

    for idx, row in enumerate(preview):
        ne_vals = [c for c in row if not is_empty_cell(c)]
        ne = len(ne_vals)
        if ne < min_cols:
            continue
        str_vals = [str(c).strip() for c in ne_vals]
        unique_ratio = len(set(str_vals)) / ne
        if unique_ratio < 0.7:
            continue
        label_ratio = sum(1 for c in ne_vals if is_header_label_cell(c)) / ne
        meta_hits = sum(1 for s in str_vals if METADATA_RE.search(s))
        width_ratio = ne / max_cols

        next_bonus = 0.0
        for nxt in preview[idx + 1 : idx + 4]:
            nxt_ne = [c for c in nxt if not is_empty_cell(c)]
            if len(nxt_ne) >= max(1, math.floor(ne * 0.5)):
                data_ratio = sum(1 for c in nxt_ne if is_data_like_cell(c)) / len(nxt_ne)
                next_bonus = 2.0 + data_ratio * 2.0
                break

        score = (
            width_ratio * 5.0
            + label_ratio * 5.0
            + unique_ratio * 2.0
            + next_bonus
            - meta_hits * 4.0
            - idx * 0.08
        )
        if score > best_score:
            best_score = score
            best_idx = idx

    if best_idx is None:
        for idx, cnt in enumerate(non_empty_counts):
            if cnt > 0:
                best_idx = idx
                break
        if best_idx is None:
            return None, "sheet contains only empty cells"
        header_row = best_idx + 1
        reason = f"fallback to first non-empty row {header_row}"
    elif best_idx == 0:
        header_row = 1
        reason = "row 1 matched dense header criteria"
    else:
        header_row = best_idx + 1
        reason = f"skipped {best_idx} title/metadata/blank row(s) before dense header at row {header_row}"
    return header_row, reason


def parse_1based_header_row(raw, *, allow_auto: bool = False) -> int | str:
    text = str(raw).strip()
    if allow_auto and text.lower() == "auto":
        return "auto"
    if not re.fullmatch(r"\d+", text):
        if allow_auto:
            raise ValueError(f'--header-row 必须是 >= 1 的 1 基整数或 "auto"，收到：{raw}')
        raise ValueError(f"--header-row 必须是 >= 1 的 1 基整数（首行为 1），收到：{raw}")
    val = int(text)
    if val < 1:
        if allow_auto:
            raise ValueError(f'--header-row 必须是 >= 1 的 1 基整数或 "auto"（首行为 1），收到：{raw}')
        raise ValueError("--header-row 必须是 >= 1 的 1 基整数（首行为 1）")
    return val


def open_openpyxl_workbook(file_path: str | Path):
    try:
        import openpyxl  # type: ignore
    except ImportError:
        sys.stderr.write(
            "缺少可选依赖 openpyxl，无法读取 .xlsx/.xlsm 文件；请运行：python3 -m pip install openpyxl\n"
        )
        sys.exit(1)
    return openpyxl.load_workbook(filename=str(file_path), read_only=True, data_only=True)


def open_xlrd_workbook(file_path: str | Path):
    try:
        import xlrd  # type: ignore
    except ImportError:
        sys.stderr.write(
            "缺少可选依赖 xlrd，无法读取旧版 .xls 文件；请运行：python3 -m pip install xlrd（或另存为 .xlsx / .csv）\n"
        )
        sys.exit(1)
    return xlrd.open_workbook(filename=str(file_path), on_demand=True)


def iter_xlrd_rows(sheet, datemode: int, *, start_row: int = 1, max_row: int | None = None):
    import xlrd  # type: ignore

    end_r = sheet.nrows if max_row is None else min(sheet.nrows, max_row)
    for r_idx in range(start_row - 1, end_r):
        row = []
        for c_idx in range(sheet.ncols):
            cell = sheet.cell(r_idx, c_idx)
            if cell.ctype == xlrd.XL_CELL_DATE:
                row.append(xlrd.xldate_as_datetime(cell.value, datemode))
            elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                row.append(bool(cell.value))
            elif cell.ctype == xlrd.XL_CELL_EMPTY:
                row.append(None)
            else:
                row.append(cell.value)
        yield row
