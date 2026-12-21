# Shelf OCR 2.0

## Using OCR

Open a PDF or picture and expand **Text recognition (OCR)** above the reader. Choose a language and quality preset, then start recognition. Automatic detection keeps native text and checks for a scanned body beneath a selectable header or footer. **Force OCR** asks Shelf to recognize selected pages even when it detects native text. Use the start and end fields for a range or enter a list such as `1, 3–5` in **Selected pages**. A list takes precedence over the start and end fields.

**Fast** targets 150 DPI without image retries. **Balanced** targets 220 DPI and can retry at 300 DPI. **High accuracy** targets 320 DPI and can retry at 400 DPI. The render limit in Settings can reduce any of these targets. A job runs on one page at a time. **Cancel** stops it and keeps the finished pages, and **Resume OCR** continues that same selection. Jobs interrupted by closing the app resume on launch. **Retry problem pages** selects failed and low-confidence pages. **Reprocess pages** includes prior OCR results while keeping a better result when the new attempt scores lower.

English, French, Arabic, and the mixed combinations in the language menu are local. Settings shows the installed language packs, the active engine family, and controls for the default language, quality, render budget, and image retries. Install an additional or replacement model from a local `.traineddata` or `.traineddata.gz` file. The application does not download models or send documents, recognized text, or diagnostics.

Search results are available as pages finish. Reprocessed scans have selectable OCR text and support highlights in the PDF and image readers. Zoom and quarter-turn rotations use the normalized page coordinates. On mixed PDF pages, select the native and OCR text separately. Legacy OCR text remains searchable. Reprocess a legacy page to add word positions.

## What the audit found

- The previous queue excluded a page as soon as the indexer found any native text. The reproducible mixed PDF contained a scanned body and a selectable footer, and the baseline skipped it.
- The fixed render path had no alternate segmentation or orientation pass. The upside-down fixture produced 86.8% character error before the redesign.
- Empty recognition was stored the same way as successful recognition. A page with no output could be permanently treated as finished. The queue also had no initialization or page watchdog. A corrupted PDF crashed the baseline worker in the benchmark.
- Native reindexing deleted OCR on overlapping pages. Saving OCR also lacked the same path and revision checks used by native indexing, so a worker could race a relink or a content change. Page output, progress and lifecycle were largely independent.
- Completion previously caused the parent to terminate the worker as soon as the worker signalled completion. Cleanup now finishes before completion is signalled. The audit found resource lifetime and peak-memory problems, but the benchmark does not establish a persistent memory leak.

## Architecture and data migration

The worker analyzes PDF text item coverage, character quality, and PDF image paint operations before recognition. It renders with PDF.js and the existing Canvas package. The original render is always an accuracy candidate. The adaptive path can use contrast and grayscale, a turn correction, small deskew, sparse segmentation, upscaling and adaptive thresholding. Scanner-border and speckle cleanup are confined to the preprocessing candidates. The retry evaluator scores confidence, character count, script consistency, and malformed or repeated output. It keeps the strongest candidate. Resolution, number of attempts and per-page time are bounded.

The engine adapter wraps local Tesseract.js LSTM initialization, recognition, word and line layouts, and cleanup. The worker reuses the initialized engine across the pages of a document. It uses one worker per active document and frees it at the end rather than retaining language models across idle jobs. The queue records pending, processing, completed, low-confidence, blank, failed, cancelled and skipped states. Worker crashes and timeouts retry a page once before continuing to the next. Jobs and page progress survive restarts. Explicit source-change checks reject stale output.

Migration 10 adds `ocr_jobs.options`, `ocr_pages` for durable work and page status, and `ocr_layouts` for revision-scoped spatial data. It keeps `doc_pages`, existing OCR text, FTS5 and annotation tables. Normalized word and line boxes, engine and model identifiers, confidence, duration and page dimensions are stored per recognized page. OCR adds supplementary text beside native text, stripping exact normalized lines already indexed from native extraction. Page text and spatial data are replaced in one transaction. Backups include the new tables automatically. The original files are read-only to OCR. Shelf creates its standard pre-migration database backup on first upgrade.

The local `logs/ocr.log` records status, page and document IDs, attempts, confidence, duration and operational failures. It rotates at approximately 1 MB. It excludes file paths and recognized text.

## Benchmarks

The reproducible, synthetic corpus is in `SHELF/scripts/benchmark-ocr.mjs` and `SHELF/scripts/ocr-benchmark-fixtures.mjs`. Run from `SHELF` after a production build.

```text
node scripts/benchmark-ocr.mjs out/main/ocr.js
node scripts/check-ocr-desktop.mjs
```

The benchmark also accepts a baseline worker path plus `--legacy` to reproduce the old native-text exclusion when submitting the mixed PDF. For model experiments, set `SHELF_OCR_MODEL_DIR` to a folder of local, uncompressed `eng.traineddata`, `fra.traineddata`, and `ara.traineddata` files. Missing files use the bundled model. The benchmark makes no network requests. Image CER and WER use NFC and whitespace normalization, with the mean taken across 13 fixtures. RSS is sampled across the benchmark process and its workers and is not the incremental memory of a single page. Timings include initialization and are single-run observations.

| Synthetic case | Previous CER / WER | OCR 2.0 CER / WER |
|---|---:|---:|
| Mean across image fixtures | 15.42% / 21.33% | 0.82% / 4.55% |
| English, French and Arabic clean fixtures | 0% / 0% each | 0% / 0% each |
| Mixed English and French | 4.5% / 27.3% | 1.5% / 9.1% |
| Mixed Arabic and Latin script | 9.1% / 50% | 9.1% / 50% |
| 180-degree scan | 86.8% / 100% | 0% / 0% |
| Synthetic table | 100% / 100% | 0% / 0% |

The mixed PDF went from one of two scanned text pages recognized to both. The redesigned worker skipped the native page and explicitly classified the blank page. All 16 scanned pages in the long fixture were recognized in both versions. The previous run took 6.12 seconds and peaked at 267 MiB RSS. The final run took 6.77 seconds and peaked at 287 MiB. Earlier spatial prototypes requested the full symbol tree and reached 377–420 MiB on the same fixture. The final worker requests only the word and line rows. Median image time was 643 ms before and 893 ms after. Treat timings as single-run observations. The corrupt PDF changed from a worker crash to a structured error. The low-resolution, skewed, inverted and noisy image fixtures produced zero CER in both versions. The fixtures do not establish accuracy for arbitrary scans.

## Model, dependency and redistribution review

The runtime still uses the existing Apache-2.0 Tesseract.js and bundled Tesseract models, Apache-2.0 PDF.js, and MIT Canvas binding. This rework adds no shipping dependency or language-model file. Canvas can perform the current preprocessing and supplies the platform binding Shelf already ships, so adding Sharp and its native image-processing distribution would duplicate capabilities for this implementation. [Shelf third-party notices](../THIRD_PARTY_NOTICES.md) · [Tesseract model documentation](https://tesseract-ocr.github.io/tessdoc/Data-Files.html)

The same synthetic run with the official `tessdata_fast` set produced 0.70% mean CER and 3.85% mean WER. The supplied LSTM build could not execute the floating-point `tessdata_best` pack reliably. It emitted a missing WebAssembly function and failed recognition on the 12 nonblank image cases. These runs do not establish a throughput advantage for switching the default. The downloaded model files were development fixtures and are excluded from installers. Both official model repositories publish Apache-2.0 terms. [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) · [tessdata_best](https://github.com/tesseract-ocr/tessdata_best)

Native Tesseract was considered as a separate packaged runtime, with additional platform binaries and a separate test matrix. RapidOCR and PaddleOCR-compatible ONNX models would need audited model files, detection and orientation behavior, an Arabic-capable recognizer, and Windows and Linux packaging validation for Node ONNX Runtime. No native or ONNX engine was integrated or speed-tested. A project license does not establish redistribution terms for every model artifact. [Native Tesseract](https://github.com/tesseract-ocr/tesseract) · [RapidOCR](https://github.com/RapidAI/RapidOCR) · [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) · [ONNX Runtime Node binding](https://github.com/microsoft/onnxruntime/tree/main/js/node)

## Platform verification and limitations

The Electron smoke test uses a temporary Shelf profile and verifies the mixed PDF, OCR of its selectable-footer page, a blank page, exact search highlighting, an OCR highlight, and selectable picture text. It ran on Windows x64 and Ubuntu x64 under WSL2 and Xvfb. The Windows NSIS and Linux Debian package builds use the existing platform-specific dependencies and Electron settings. Packaging includes only the three runtime output directories, excluding benchmark models and artifacts.

With the same Electron version, unsigned NSIS settings, and third-party notices, the clean Windows checkout containing the previous OCR implementation produced a 145,673,608-byte installer. The updated workspace produced a 145,716,954-byte installer, an increase of 43,346 bytes including other changes already present in the workspace. The Ubuntu amd64 Debian package was 131,959,064 bytes. RPM and AppImage were outside this packaging check.

Page analysis is heuristic. Dense or unusually encoded native text on top of a scan may still need **Force OCR**. PDF rendering can drop images over the decode ceiling, and protected or malformed files can require an unprotected readable copy. The selection layer preserves word positions and reading order from the engine. Mixed-script reading order and complex tables remain imperfect. The Arabic-only fixture passed, and mixed Arabic and Latin-script error remains measurable. Only one OCR engine ships. The cancellation control doubles as a resumable stop. Verification used synthetic fixtures on Windows x64 and Ubuntu x64 under WSL2.
