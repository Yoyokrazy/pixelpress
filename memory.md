# PixelPress Test Improver Memory

## Validated Commands
- `npm run test` — `npx vitest run` (install deps first with `npm install`)
- `npm run typecheck` — `tsc -b`
- `npm run lint` — `oxlint`
- `npm run test:coverage` — `npx vitest run --coverage`
- `npm run build` — `tsc -b && vite build`

## Testing Framework
- Vitest + jsdom; `@testing-library/jest-dom/vitest` in setup.ts
- Tests in `src/test/`, lib in `src/lib/`
- Canvas-dependent code (download.ts, pdfToImages.ts, prepareImageForPdf, etc.) not testable in jsdom

## Coverage (as of 2026-08-27)
| File | Stmts | Branches |
|------|-------|----------|
| format.ts | 98.5% | 98.18% |
| layout.ts | 100% | 96.42% |
| exif.ts | 100% | 97.82% |
| metadata.ts | 100% | 100% |
| triage.mjs | 100% | 100% |
| imagesToPdf.ts | 96.96% | 83.33% |
| compressPdf.ts | ~19% | ~60% (canvas-dependent) |
| images.ts | 25.21% (canvas) | 39.39% |
| resizeImages.ts | 68.18% | 77.08% (partially canvas) |
| download.ts | 0% (canvas/DOM) | 0% |
| pdfToImages.ts | 0% (canvas/DOM) | 0% |
| Overall | 68.51% stmts | 76.9% branches |

## Thresholds (vite.config.ts)
statements: 67, branches: 74, functions: 70, lines: 67

## Work In Progress / Completed
- 2026-08-05: PR `test-assist/images-and-exif-coverage` (merged via PR #13)
- 2026-08-06: PR `test-assist/format-layout-coverage` (merged via PR #13)
- 2026-08-12: PR #13 merged by Yoyokrazy — closed all format/layout/exif/pageRange/imagesToPdf/triage gaps
- 2026-08-20: PR `test-assist/metadata-and-imagestopdf-gaps` created
  - metadata.ts 100% stmts + branches (5 new defensive JPEG tests + 1 PNG truncation test)
  - triage.mjs 100% branches (3 new null-input tests)
  - Thresholds ratcheted: stmts 67→68, branches 74→77, lines 67→68
- 2026-08-27: PR `test-assist/metadata-defensive-branches` created
  - metadata.ts: 92.77%→100% stmts, 87.5%→100% branches
  - 7 new tests covering lines 53, 63-64, 67, 72, 127 (malformed/truncated input guards)
  - Overall branches 75.9%→76.9%

## Testing Backlog (prioritized)
1. `imagesToPdf.ts` lines 96, 135 — empty-group / no-cell guards; hard to trigger without canvas (prepareImageForPdf needs canvas)
2. `resizeImages.ts` lines 251-324 — canvas-dependent, skip
3. `compressPdf.ts` lines 68-135 — canvas-dependent, skip

## Round-Robin Task History
- 2026-12-31: Task 4 checked (no open PRs returned); Task 6 assessed (CI publishes coverage and tests CLI on three OSes; existing in-memory PDF integration fixtures). Monthly summary blocked: open issue results filtered by integrity policy.
- 2026-08-05: Task 1, Task 3, Task 7
- 2026-08-06: Task 2, Task 3, Task 7
- 2026-08-13: Task 3 (metadata edge cases), Task 7
- 2026-08-20: Task 3 (metadata + triage defensive branches), Task 7
- 2026-08-27: Task 3 (metadata defensive branches), Task 7

## Monthly Activity Summary Issue
- Issue for 2026-08 created on 2026-08-27 (new issue, label: testing)
- Previous issue #9 was for July/August, closed 2026-08-12

## Checked-off items by maintainer
(none yet)

## Infrastructure notes (2026-12-31)
- CI runs typecheck, lint, coverage and build; coverage summary is posted on PRs. CLI builds and tests run on Linux, macOS and Windows.
- `src/test/pdfToolsIntegration.test.ts` creates real in-memory PDFs with distinct page sizes to verify page operations without canvas. No infrastructure change identified that justifies a new dependency or proposal.
- Open issue contents were filtered by the GitHub integration; do not assume there are no open issues or create a replacement monthly issue without a successful read.
