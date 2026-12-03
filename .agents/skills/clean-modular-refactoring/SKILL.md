---
name: clean-modular-refactoring
description: >-
  Enforces incremental single-responsibility refactoring, clear naming and class cohesion,
  file-size extraction (~200-300 lines), directory subfolder grouping (>5 files), and
  zero-regression verification before and after changes. Activate whenever modifying
  existing code, adding features, or refactoring modules in this repository.
---

# Clean Modular Refactoring & Package Hygiene

Use this workflow automatically on every code change, new module, and refactor so implementations stay readable, segregated, and regression-free across any AI coding harness.

## 1. Read & Understand Before Editing

1. Inspect the target function, surrounding callers, exports, IPC channels, DOM IDs, and EventBus events before changing code.
2. Confirm what behavior currently works and note exact checks to re-run after editing.

## 2. Incremental Single-Responsibility Extraction

Never rewrite a large flow or file in one sweeping change:

1. Identify cohesive sub-responsibilities inside a large function (validation, parsing, formatting, DOM binding, error mapping, API calls).
2. Extract **one small, single-responsibility function at a time** with a descriptive name (`camelCase` verbs/nouns that explain intent without needing long comments).
3. Compose the parent orchestrating function sequentially from those focused helper functions while keeping external inputs/outputs unchanged.
4. Keep edits surgical — do not touch unrelated functions unless they breach the size or cohesion thresholds below while you are actively modifying that module.

## 3. File Size, Class Cohesion & Folder Grouping Rules

Apply these thresholds continuously on every file you write or modify:

1. **File Size (~200–300 Lines):** Whenever a file reaches or exceeds 200–300 lines, inspect it and extract cohesive responsibilities (renderers, parsers, state helpers, error classifiers, UI sub-components) into dedicated, well-named files.
2. **Class & Module Cohesion:** When a class or module accumulates too many methods or mixed concerns, extract cohesive method groups into their own helper class or module file.
3. **Directory Grouping (>5 Files):** Whenever a folder exceeds 5 files (or adding files pushes it past 5), group related files into clean, domain-aligned subfolders/packages matching existing repository conventions (such as `renderer/modules/player/`, `renderer/modules/browser/`, `src/main/services/p2p/`).
4. **Backward Compatibility:** Preserve existing public exports, `src/shared/ipcChannels.json` channels, `preload.js` APIs, DOM IDs, and `appEvents` contracts unless all callers are explicitly updated in the same change.

## 4. Mandatory Zero-Regression Verification

Before finishing any step or refactor:

1. Run syntax/type checks on every touched file (`node --check <file>` for JS, JSON parse checks, CSS brace balance checks, HTML DOM ID checks).
2. Re-run runtime/functional checks matching what worked before the refactor to confirm zero regression in existing features.
3. Review modified file line counts (`wc -l`) and directory file counts (`ls`) to verify thresholds are respected.
