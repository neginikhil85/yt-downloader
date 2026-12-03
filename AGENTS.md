# Project Agent Guidelines

- Always activate and follow [clean-modular-refactoring](file://.agents/skills/clean-modular-refactoring/SKILL.md) (`.agents/skills/clean-modular-refactoring/SKILL.md`) whenever writing, modifying, or refactoring code in this repository.
- Extract large functions incrementally into small single-responsibility functions with clear names, extract cohesive responsibilities into separate files when a file exceeds ~200–300 lines, and group folders into domain subfolders when a directory exceeds 5 files.
- Always verify existing behavior before and after changes so previously working functionality never breaks.
- Never run `git commit` or `git push` automatically; provide commands for manual review instead.
