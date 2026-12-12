#!/usr/bin/env python3
"""Lightweight multi-sheet Excel reader for planners-quali-box (zero heavy ML deps).

ADR-0019 Sibling Sync Pair [excel-reader]:
  - 01-data-analysis/planners-quali-box/scripts/lib/read_excel.py
  - 01-data-analysis/planners-quanti-box/scripts/lib/read_excel.py
Shared kernel: _shared/primitives/excel_core.py -> scripts/lib/excel_core.py
Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
两仓显式 `--header-row` 统一采用面向人类的 1-based 行号（>= 1，首行为 1）。
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

_HERE = str(Path(__file__).resolve().parent)
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from excel_core import (  # noqa: E402
    SUPPORTED_XLS_EXTS,
    SUPPORTED_XLSX_EXTS,
    iter_xlrd_rows,
    open_openpyxl_workbook,
    open_xlrd_workbook,
    parse_1based_header_row,
    serialize_cell,
)


def normalize_headers(raw_headers):
    seen: dict[str, int] = {}
    out: list[str] = []
    for idx, cell in enumerate(raw_headers):
        base = str(cell).strip() if cell is not None and str(cell).strip() != "" else f"col_{idx + 1}"
        count = seen.get(base, 0) + 1
        seen[base] = count
        out.append(base if count == 1 else f"{base}_{count}")
    return out


def read_xlsx(
    path: Path,
    selected_sheets: list[str] | None,
    header_row: int,
    *,
    meta_only: bool = False,
) -> dict:
    wb = open_openpyxl_workbook(path)
    try:
        available = list(wb.sheetnames)
        if selected_sheets:
            missing = [s for s in selected_sheets if s not in available]
            if missing:
                sys.stderr.write(
                    f"工作簿 {path.name} 中不存在工作表：{', '.join(missing)}（可用：{', '.join(available)}）\n"
                )
                sys.exit(1)
            target_sheets = selected_sheets
        else:
            target_sheets = available

        sheets_out = []
        for name in target_sheets:
            ws = wb[name]
            iter_kwargs = {"min_row": header_row, "values_only": True}
            if meta_only:
                iter_kwargs["max_row"] = header_row
            rows_iter = ws.iter_rows(**iter_kwargs)
            raw_headers = None
            headers: list[str] = []
            rows_out = []
            for row_idx, raw_row in enumerate(rows_iter, start=header_row):
                if row_idx == header_row:
                    raw_headers = list(raw_row)
                    headers = normalize_headers(raw_headers)
                    if meta_only:
                        break
                    continue
                if raw_headers is None:
                    continue
                values = [serialize_cell(v) for v in raw_row]
                if not any(v != "" and v is not None for v in values):
                    continue
                rec = {"__sheet": name, "__logical_row": row_idx}
                for col_idx, header in enumerate(headers):
                    rec[header] = values[col_idx] if col_idx < len(values) else ""
                rows_out.append(rec)
            if raw_headers is None:
                if selected_sheets:
                    sys.stderr.write(
                        f"Requested 1-based header_row {header_row} out of range for sheet '{name}'.\n"
                    )
                    sys.exit(1)
                continue
            entry = {
                "name": name,
                "header_row": header_row,
                "headers": headers,
                "rows": rows_out,
            }
            if meta_only and isinstance(ws.max_row, int):
                entry["total_rows"] = ws.max_row
            sheets_out.append(entry)
        if not sheets_out and target_sheets:
            sys.stderr.write(
                f"Requested 1-based header_row {header_row} out of range for workbook {path.name}.\n"
            )
            sys.exit(1)
        return {"path": str(path), "sheets": sheets_out}
    finally:
        wb.close()


def read_xls(
    path: Path,
    selected_sheets: list[str] | None,
    header_row: int,
    *,
    meta_only: bool = False,
) -> dict:
    wb = open_xlrd_workbook(path)
    try:
        available = wb.sheet_names()
        if selected_sheets:
            missing = [s for s in selected_sheets if s not in available]
            if missing:
                sys.stderr.write(
                    f"工作簿 {path.name} 中不存在工作表：{', '.join(missing)}（可用：{', '.join(available)}）\n"
                )
                sys.exit(1)
            target_sheets = selected_sheets
        else:
            target_sheets = available

        sheets_out = []
        for name in target_sheets:
            sh = wb.sheet_by_name(name)
            try:
                if sh.nrows < header_row:
                    if selected_sheets:
                        sys.stderr.write(
                            f"Requested 1-based header_row {header_row} out of range for sheet '{name}'.\n"
                        )
                        sys.exit(1)
                    continue
                headers = normalize_headers(sh.row_values(header_row - 1))
                rows_out = []
                if not meta_only:
                    for offset, raw_row in enumerate(
                        iter_xlrd_rows(sh, wb.datemode, start_row=header_row + 1)
                    ):
                        r_logical = header_row + 1 + offset
                        raw_vals = [serialize_cell(v) for v in raw_row]
                        if not any(v != "" and v is not None for v in raw_vals):
                            continue
                        rec = {"__sheet": name, "__logical_row": r_logical}
                        for col_idx, header in enumerate(headers):
                            rec[header] = raw_vals[col_idx] if col_idx < len(raw_vals) else ""
                        rows_out.append(rec)
                entry = {
                    "name": name,
                    "header_row": header_row,
                    "headers": headers,
                    "rows": rows_out,
                }
                if meta_only:
                    entry["total_rows"] = sh.nrows
                sheets_out.append(entry)
            finally:
                wb.unload_sheet(name)
        if not sheets_out and target_sheets:
            sys.stderr.write(
                f"Requested 1-based header_row {header_row} out of range for workbook {path.name}.\n"
            )
            sys.exit(1)
        return {"path": str(path), "sheets": sheets_out}
    finally:
        wb.release_resources()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Read multi-sheet .xlsx/.xls workbook into logical JSON records for planners-quali-box."
    )
    parser.add_argument("path", help="Path to .xlsx/.xlsm/.xls file")
    parser.add_argument(
        "--sheet",
        default="",
        help="Optional single sheet name to read on demand (shorthand for --sheets '[\"<name>\"]')",
    )
    parser.add_argument(
        "--sheets",
        default="",
        help="Optional JSON array of sheet names to read on demand (default: all non-empty sheets)",
    )
    parser.add_argument(
        "--header-row",
        default="1",
        help="1-based header row index (>= 1, top row is 1; default: 1)",
    )
    parser.add_argument(
        "--meta-only",
        action="store_true",
        help="Return sheet metadata and headers without materializing data rows",
    )
    args = parser.parse_args(argv)

    try:
        header_row = int(parse_1based_header_row(args.header_row, allow_auto=False))
    except ValueError as exc:
        sys.stderr.write(f"{exc}\n")
        return 2

    file_path = Path(args.path)
    if not file_path.is_file():
        sys.stderr.write(f"找不到 Excel 文件：{file_path}\n")
        return 1

    selected: list[str] | None = None
    if args.sheet.strip() and args.sheets.strip():
        sys.stderr.write("--sheet 与 --sheets 不能同时传入\n")
        return 2
    if args.sheet.strip():
        selected = [args.sheet.strip()]
    elif args.sheets.strip():
        try:
            parsed = json.loads(args.sheets)
            if not isinstance(parsed, list) or not all(isinstance(x, str) for x in parsed):
                raise ValueError("must be JSON string array")
            selected = parsed
        except Exception as exc:  # noqa: BLE001
            sys.stderr.write(f"--sheets 参数无效：{exc}\n")
            return 2

    suffix = file_path.suffix.lower()
    if suffix in SUPPORTED_XLSX_EXTS:
        result = read_xlsx(file_path, selected, header_row, meta_only=args.meta_only)
    elif suffix in SUPPORTED_XLS_EXTS:
        result = read_xls(file_path, selected, header_row, meta_only=args.meta_only)
    else:
        sys.stderr.write(f"不支持的 Excel 扩展名：{suffix}（仅支持 .xlsx/.xlsm/.xls）\n")
        return 2

    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
