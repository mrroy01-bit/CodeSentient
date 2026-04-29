# CodeSentient Agent Rules

## Project Goals
- Build a local coding assistant for VS Code that feels closer to an autonomous coding agent.
- Keep the first iterations simple, inspectable, and safe for local development.
- Grow in phases: engine context, approval controls, tool access, memory, then richer UI.

## Current Stack
- VS Code extension in `extension/`
- Local engine in `engine/`
- Shared types/config in `shared/`
- Ollama-backed local model responses

## Coding Style
- Prefer small, readable modules over large abstractions.
- Keep dependencies light unless they unlock a clear product gain.
- Favor explicit data flow between extension and engine.
- Document user-facing behavior in code when the control flow is non-obvious.
- Preserve graceful failure paths for missing engine, missing model, or missing workspace context.

## Product Direction
- Approval modes:
  - `safe`: ask before significant actions and bias toward review/planning.
  - `auto`: allow a more autonomous assistant posture.
- Tooling roadmap:
  - file system access
  - terminal execution
  - memory via JSON or vector-backed storage
- UI roadmap:
  - CLI first
  - richer app layout later with explorer, editor, and AI chat panes

## Constraints
- Do not imply that tools exist when they are only planned.
- If a feature is scaffolded but not yet fully implemented, surface that honestly in docs and prompts.
- Treat `AGENTS.md` as a project-level source of truth for assistant behavior.
