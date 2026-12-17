# Implementation Plan: Module 8 — Final Copy Fixes, RiskBench Evaluation Suite, 24/7 Cloud Hosting Prep & Official Dubai Chamber Submission Kit

> **Track ID:** `module_8_riskbench_hosting_submission_20261217`  
> **Branch:** `dubai-mvp`  
> **Specification:** [spec.md](./spec.md)  
> **Workflow:** [../../workflow.md](../../workflow.md)

---

## Phase 1: Final Residual Copy Fixes, Mine Clearance Labels & Simulated-Data Disclosure (TDD)

- [x] Task: Replace Stale `"5-agent"` Strings with `"7-agent"` Across Backend & Frontend
  - [x] Write/update unit assertion or verify test coverage across touched schemas/comments (`backend/app/routers/incidents.py` L86, `backend/app/agents/service.py` L682, `backend/app/schemas/incidents.py` L50, `src/services/riskEngineApi.ts` L255, `src/store/SimContext.tsx` L1671) (`Red`/`Refactor`)
  - [x] Update all 5 `"5-agent"` strings/docstrings to `"7-agent"` cleanly (`Green`)

- [x] Task: Fix `mine-crisis` Clearance Labels & Add Simulated-Data Disclosure (`ImpactReportModal.tsx`, `WelcomeModal.tsx`)
  - [x] Write failing unit tests in `src/components/ImpactReportModal.test.ts` verifying:
    - `buildAuditReportPrintHtml` renders `Haulage Checkpoints` and `Pit Signboards` when `siteId === 'mine-crisis'`, while preserving `Signals Preempted` and `Highway Signs` for `dubai-metro-blue` and `flood-response`
    - Print HTML & modal copy include the `"Simulated Telemetry & Agency Broadcasts"` disclosure and zero forbidden green/emerald/teal/cyan colors (`Red`)
  - [x] Update `ImpactReportModal.tsx` (`AuditPrintHtmlInput` + L406 + L1068–1075 + footer disclosure) and `WelcomeModal.tsx` (compact `"Simulated Telemetry & Agency Broadcasts"` disclosure note without adding scroll overflow) (`Green`)

- [x] Task: Phase 1 Verification & Checkpoint (Refer to `../../workflow.md` — `npm test -- --run`, `npx --no-install tsc --noEmit`, `pytest`, forbidden-color grep)

---

## Phase 2: `RiskBench` Automated Evaluation Suite & Cost-per-Task Telemetry (TDD)

- [x] Task: Create `RiskBench` Corpus & Pytest Gate (`backend/evals/scenarios.json`, `backend/tests/test_riskbench.py`)
  - [x] Author `backend/evals/scenarios.json` with `>= 24` standard and adversarial cases across `dubai-metro-blue`, `mine-crisis`, and `flood-response` covering all 6 required categories
  - [x] Write failing tests in `backend/tests/test_riskbench.py` asserting `>= 24` cases, 6-category coverage, 100% mock-mode pass rate, and structured Cost-per-Task telemetry schema (`Red`)

- [x] Task: Implement `RiskBench` CLI Runner & Cost-per-Task Reporting (`backend/evals/__init__.py`, `backend/evals/run_riskbench.py`, `docs/riskbench_results.json`, `docs/riskbench_report.md`)
  - [x] Implement `backend/evals/run_riskbench.py` supporting `python -m backend.evals.run_riskbench` (`--provider mock|ollama|cloud`), deterministic scoring per category, transparent Cost-per-Task calculation (measured tokens/latency vs. estimated Local Sovereign VPC & Cloud API hosting costs), and **"Failures Found & Fixed"** breakdown (`Green`)
  - [x] Run `backend\.venv\Scripts\python.exe -m backend.evals.run_riskbench` to generate `docs/riskbench_results.json` and `docs/riskbench_report.md`, and verify `backend/tests/test_riskbench.py` passes `100%` (`Green`)

- [x] Task: Phase 2 Verification & Checkpoint (Refer to `../../workflow.md` — `run_riskbench`, `pytest backend\tests -v`)

---

## Phase 3: 24/7 Cloud Hosting Readiness (`Dockerfile`, `.env.example`, `vercel.json`, `docker-compose.yml`)

- [x] Task: Author Backend Container & Environment Template (`backend/Dockerfile`, `.env.example`)
  - [x] Inspect Alembic configuration (`alembic.ini` / `backend/alembic/env.py`) so startup `alembic upgrade head` resolves cleanly inside the container image
  - [x] Create `backend/Dockerfile` built from repository root (`docker build -f backend/Dockerfile .`, `python:3.12-slim`, copies `backend/requirements.txt` & `backend/`, runs `alembic -c backend/alembic.ini upgrade head` + `uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8080} --forwarded-allow-ips="*"`, verified with `LLM_PROVIDER=cloud` / `mock`)
  - [x] Create `.env.example` covering all backend & frontend env vars with zero real secrets

- [x] Task: Configure Vercel Frontend Hosting & Verify Compose Alignment (`vercel.json`, `docker-compose.yml`)
  - [x] Create `vercel.json` with SPA fallback rewrite to `/index.html`
  - [x] Verify `docker-compose.yml` Postgres 16 defaults match `backend/app/config.py` and Alembic `0003`

- [x] Task: Phase 3 Verification & Checkpoint (Refer to `../../workflow.md` — static config checks, `vite build`, `pytest`)

---

## Phase 4: Production Docs Sync & Official Dubai Chamber Submission Kit

- [x] Task: Sync Repository Documentation (`README.md`, `conductor/product.md`, `conductor/tech-stack.md`)
  - [x] Rewrite stale sections across `README.md`, `conductor/product.md`, and `conductor/tech-stack.md` to match the verified 3-theater, 7-agent / 6-node architecture, Mermaid workflow, 3D Mine Digital Twin + 5 CC0 `.glb` assets, `RiskBench` results table, and Cloud Run + Vercel hosting instructions
  - [x] Verify zero stale `metro-collapse` / Namma Metro / 5-agent / `"zero .glb"` claims remain in active docs

- [x] Task: Generate Official Dubai Chamber Submission Kit (`docs/submission/`)
  - [x] Write `docs/submission/business_canvas.md` (complete 12-section AI Agent Business Canvas, 4 questions per section, `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` placeholders where pilot validation is pending)
  - [x] Write `docs/submission/agent_card.md` (complete 13-prompt Agent Card grounded in verified codebase & `RiskBench` metrics)
  - [x] Write `docs/submission/pitch_deck_blueprint.md` (Cover + 12 Content Slides + Thank You aligned to rubric weights, GCC/Dubai market expansion competitor matrix, Cost-per-Task metrics, and Slide 7 `[TO FILL AFTER MENTOR CIRCLE / USER TESTING]` placeholders + 3–4 concrete mentor validation questions)
  - [x] Write `docs/submission/video_scripts.md` (120s 6-beat Demo Video storyboard ~280 words + 6-minute Pitch Video script)

- [x] Task: Final Full-Stack Verification & Track Sign-Off
  - [x] Run `backend\.venv\Scripts\python.exe -m backend.evals.run_riskbench` (`100%` pass, fresh outputs)
  - [x] Run `backend\.venv\Scripts\python.exe -m pytest backend\tests -v` (`0` failures)
  - [x] Run `npm test -- --run`, `npx --no-install tsc --noEmit`, `npm run build` (all exit `0`)
  - [x] Run non-test `src/` forbidden-color grep (`0` hits)
  - [x] Verify `"fix the map tablets.txt"` and gitignored files remain untouched; commit locally on `dubai-mvp` (no `git push`)
