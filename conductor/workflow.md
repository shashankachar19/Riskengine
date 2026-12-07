# Project Workflow: RiskEngine (`dubai-mvp`)

This document defines the mandatory operational workflow, safety guardrails, TDD lifecycle, and verification gates for every track implemented in the RiskEngine repository.

---

## 1. Guiding Principles & Hard Safety Rules

1. **Branch & Remote Discipline:**
   - Work strictly on branch **`dubai-mvp`**.
   - **NEVER** push to remote repositories (`git push`) automatically; remote pushes require explicit user confirmation.
2. **Protect Local Gitignored Artifacts:**
   - **NEVER** modify, overwrite, move, or delete gitignored local files on disk:
     `context.md`, `resume_summary.md`, `RiskEngine_1.pptx`, `nec.md`, `old_map.tsx`, `old_map2.tsx`, `liquid-glass-button.tsx`, `liquid-glass-card.tsx`.
3. **Mandatory Documentation Verification via Context7 MCP:**
   - Before writing or modifying code involving **LangGraph**, **FastAPI**, **OSMnx**, or **Leaflet**, always look up current official APIs via Context7 MCP (`resolve-library-id` → `query-docs`) rather than relying on stale memory.
4. **No Persistent Watch-Mode Processes:**
   - Never leave `npm run dev`, `uvicorn --reload`, or other dev/watch processes running after completing a task or verification step. Always prefer single-exit runs (`CI=true`, `npx tsc --noEmit`, `npm run build`, `pytest`).
5. **The Plan & Tech Stack Are Contracts:**
   - Track all active tasks in each track's `plan.md`.
   - Document any tech-stack deviations in `conductor/tech-stack.md` before or alongside implementation.
6. **Test-Driven Development & >80% Target Coverage:**
   - Write failing tests first (Red), write minimal implementation to pass (Green), then refactor cleanly. Target >80% coverage across new backend modules (`backend/`) and shared client state utilities.
7. **PII & HITL Zero-Tolerance:**
   - Never bypass the PII redaction layer when calling any LLM, and never remove server-side `HITL-409` human authorization gates around route overrides.

---

## 2. Standard Task Workflow

All tasks inside any track follow this sequential lifecycle:

1. **Select Task:** Choose the next pending `[ ]` task from the track's `plan.md`.
2. **Mark In Progress:** Update the task marker in `plan.md` from `[ ]` to `[~]`.
3. **Verify External APIs (If Applicable):** Query Context7 MCP for current LangGraph, FastAPI, OSMnx, or Leaflet signatures used by the task.
4. **Write Failing Tests (Red Phase):**
   - Create or extend tests (`pytest` for backend, unit tests for frontend state/helpers) specifying exact acceptance criteria and edge cases (e.g., PII stripping, graph disconnect fallback, `HITL-409` reject-and-replan).
   - Run the tests and confirm they fail as expected before writing implementation code.
5. **Implement to Pass Tests (Green Phase):**
   - Implement the minimal, typed, well-structured code needed to pass all tests while conforming to `conductor/code_styleguides/`.
   - Re-run tests to confirm all pass.
6. **Refactor & Type-Check:**
   - Remove duplication, tighten types, ensure clear docstrings/JSDoc, and re-run verification checks.
7. **Document Deviations:**
   - If the architecture differs from `conductor/tech-stack.md`, stop and update `tech-stack.md` with a dated note before closing the task.
8. **Commit Code Changes:**
   - Stage only the intended files for the task (verify via `git status` that zero gitignored or unrelated files are touched).
   - Commit on branch `dubai-mvp` using Conventional Commits (`<type>(<scope>): <description>`). Do **not** push to remote.
9. **Attach Task Summary with Git Notes:**
   - Obtain the commit SHA (`git log -1 --format="%H"`) and attach a concise summary covering task name, modified files, and rationale:
     ```bash
     git notes add -m "<task summary>" <commit_hash>
     ```
10. **Update & Commit `plan.md`:**
    - Change `[~]` to `[x]` on the task line, append the 7-char commit SHA, and commit `plan.md` (e.g., `conductor(plan): Mark task '<task>' as complete`).

---

## 3. Mandatory Track & Phase Verification Gates

Before closing ANY phase or track, run the full applicable suite cleanly and confirm exit code `0`:

### Frontend Verification Gate (Required for any `src/` or `index.html` changes)
In PowerShell (`D:\Projects\Christ`):
```powershell
npx tsc --noEmit; if ($LASTEXITCODE -eq 0) { npm run build }
```
*(In bash/CI: `npx tsc --noEmit && npm run build`)*

### Backend Verification Gate (Required for any `backend/` changes)
From `D:\Projects\Christ`:
```powershell
backend\.venv\Scripts\python -m pytest
```
Or with coverage:
```powershell
backend\.venv\Scripts\python -m pytest --cov=backend --cov-report=term-missing
```

### Phase Completion Verification & Checkpointing Protocol
Triggered at the conclusion of every phase in `plan.md`:
1. Announce phase completion and determine the diff since the previous checkpoint SHA (`git diff --name-only <prev_sha> HEAD`).
2. Confirm tests cover every modified code module and run the applicable verification gate (`tsc` + `vite build`, `pytest`) cleanly. Fix any failures (max 2 automated retry cycles before halting for guidance).
3. Present a concise, concrete manual verification checklist for the user (starting/stopping commands cleanly if temporary server verification is needed — never leaving watch servers running).
4. Upon user confirmation, attach a verification report via `git notes add` on the phase's final functional commit, record `[checkpoint: <7-char sha>]` in `plan.md`, and commit `plan.md` locally on `dubai-mvp`.

---

## 4. Daily Development Commands (Windows / PowerShell)

### Setup
```powershell
# Frontend dependencies
npm install

# Backend isolated Python 3.14 environment (Module 0+)
python -m venv backend\.venv
backend\.venv\Scripts\python -m pip install --upgrade pip
backend\.venv\Scripts\pip install -r backend\requirements.txt

# PostgreSQL database container (Module 3+)
docker compose up -d
```

### Verification & Static Analysis
```powershell
# Frontend type-check & production bundle (single-run, no watch mode)
npx tsc --noEmit
npm run build

# Backend test suite & style checks
backend\.venv\Scripts\python -m pytest
```

### Running Servers Temporarily (Manual Testing Only)
Never leave these running in background watch mode after finishing an agent task:
```powershell
# Frontend dev server (stop with Ctrl+C when done testing)
npm run dev

# Backend FastAPI server (stop with Ctrl+C when done testing)
backend\.venv\Scripts\uvicorn backend.app.main:app --port 8000
```

---

## 5. Commit & Quality Standards

### Conventional Commit Format
```text
<type>(<scope>): <description>
```
Allowed `<type>` values: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `conductor`.  
Allowed `<scope>` examples: `protocol`, `routing`, `agents`, `security`, `gis`, `dubai-metro`, `eval`, `plan`.

### Pre-Close Quality Checklist
- [ ] On branch `dubai-mvp` (not `master`/`main`, never auto-pushed)
- [ ] Zero gitignored local files modified or removed
- [ ] Context7 MCP consulted for any LangGraph, FastAPI, OSMnx, or Leaflet API changes
- [ ] `npx tsc --noEmit` & `npm run build` pass (if frontend changed)
- [ ] `pytest` suite passes cleanly inside `backend/.venv` (if backend changed)
- [ ] No dev servers left running in watch mode
- [ ] Code conforms to [`conductor/code_styleguides/`](./code_styleguides/)
- [ ] No hardcoded API keys or PII exposed in logs/prompts
