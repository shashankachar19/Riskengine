# RiskEngine Shared REST & WebSocket Protocol Contract (`v1.0.0`)

> **Scope:** Canonical API and WebSocket event specification shared between the React/TypeScript frontend ([`src/types/protocol.ts`](../src/types/protocol.ts)) and the Python FastAPI/Pydantic v2 backend ([`backend/app/schemas/protocol.py`](../backend/app/schemas/protocol.py)).  
> **Module Status:** Module 0 implements `GET /api/health`, `WS /ws/incidents/{incident_id}`, and full bidirectional validation for all 10 core event schemas. Additional REST endpoints documented below are reserved for Modules 2–3.

---

## 1. Coordinate System Convention (CRITICAL)

- **Protocol & Backend Wire Format (`GeoJsonLngLat`):** All `ROUTE_COMPUTED.coordinates` arrays strictly follow RFC 7946 GeoJSON tuple ordering: **`[lng, lat]`** (`longitude` in `[-180, 180]`, `latitude` in `[-90, 90]`).
  - Example (Dubai Metro Blue Line): `[55.2708, 25.2048]`
  - Example (Sandur Mine, Ballari): `[76.5486, 15.0826]`
- **Frontend Leaflet Adapter Rule (Module 4+):** `Leaflet` (`L.polyline`, `L.marker`, `L.circle`) expects `[lat, lng]`. Frontend map components MUST explicitly transform `([lng, lat]) => [lat, lng]` when passing `ROUTE_COMPUTED.coordinates` to Leaflet APIs.

---

## 2. REST Endpoints

### 2.1 Active in Module 0

#### `GET /api/health`
Returns service readiness, version, and active LLM runtime configuration (`ollama`, `cloud`, or `mock`).

**Response (`200 OK`, `HealthResponse`):**
```json
{
  "status": "ok",
  "version": "0.1.0",
  "llm_provider": "ollama"
}
```

### 2.2 Incident Orchestration, Auth & Fault-Injection Endpoints (Modules 2–3)
- `POST /api/auth/demo-token` — Issue a signed HS256 JWT (`role`: `"COMMANDER" | "OBSERVER"`, `tenant_id`, `username`) returning `AuthTokenResponse` when `ENABLE_DEMO_AUTH=true`.
- `POST /api/incidents` — Create a new tenant-scoped crisis session (`site_id`), persist in DB, and compute primary route (`COMMANDER` JWT required).
- `POST /api/incidents/{incident_id}/trigger` — Execute 5-node LangGraph workflow until `HITL-409` pause (`COMMANDER` JWT required).
- `POST /api/incidents/{incident_id}/telemetry` — Persist sensor readings into `telemetry_events` and auto-trigger `HITL-409` on threshold breach (`COMMANDER` JWT required).
- `POST /api/incidents/{incident_id}/inject-blockage` — Inject clicked `[lng, lat]` GeoJSON blockage (`InjectBlockageRequest`), persist hazard, recompute dynamic detour, and halt at `HITL-409` (`COMMANDER` JWT required).
- `POST /api/incidents/{incident_id}/hitl` — Submit `HITL_DECISION` (`approve` or `reject_replan`) to resume a checkpointed LangGraph `interrupt()` (`COMMANDER` JWT required).
- `GET /api/incidents/{incident_id}` — Read tenant-scoped incident snapshot (`COMMANDER` or `OBSERVER` JWT).
- `GET /api/incidents/{incident_id}/audit` — Retrieve database-persisted `AuditReportResponse` including `telemetry_events`, `agent_tool_traces`, `hitl_decisions`, and `pii_redactions_count` (`COMMANDER` or `OBSERVER` JWT).

---

## 3. WebSocket Endpoint

### `WS /ws/incidents/{incident_id}`

1. **Handshake (On Connect):**
   - Server accepts the WebSocket connection (`await websocket.accept()`).
   - Server immediately emits a `SESSION_READY` JSON frame matching the path `incident_id`.
2. **Inbound Client Frames (Module 0 Behavior):**
   - Server reads incoming JSON payloads, validates against the `RiskEngineEvent` Pydantic v2 discriminated union (`discriminator="type"`), and echoes the canonical JSON back to the caller.
   - If incoming data is invalid UTF-8 JSON or fails Pydantic validation, the server emits a recoverable `ERROR` frame instead of crashing the connection.
3. **Modules 2–4 Behavior:**
   - Streams live `TELEMETRY_BREACH`, `AGENT_THOUGHT`, `TOOL_CALL`, `ROUTE_COMPUTED`, `HITL_REQUIRED`, `DISPATCH_CONFIRMED`, `INCIDENT_RESOLVED`, and `ERROR` events pushed by the LangGraph workflow; accepts `HITL_DECISION` and hazard triggers from authenticated `COMMANDER` clients.

---

## 4. Base Event Envelope

Every WebSocket frame shares these 4 envelope fields and is discriminated by `type`:

| Field | Type | Constraints / Format |
| :--- | :--- | :--- |
| `type` | `string` (Literal) | One of the 10 event identifiers below |
| `event_id` | `string` | Unique identifier (UUIDv4 string) |
| `incident_id` | `string` | Incident / LangGraph thread identifier |
| `timestamp` | `string` | ISO-8601 UTC timestamp (`YYYY-MM-DDTHH:MM:SSZ` or offset) |

---

## 5. Event Schema Specifications (10 Core Event Types)

### 5.1 `SESSION_READY` *(Server → Client)*
Emitted immediately after WebSocket connect.
```json
{
  "type": "SESSION_READY",
  "event_id": "evt-001",
  "incident_id": "inc-dubai-01",
  "timestamp": "2026-12-07T16:00:00Z",
  "scenario_id": "dubai-metro",
  "protocol_version": "1.0.0",
  "llm_provider": "ollama",
  "message": "WebSocket session initialized for incident inc-dubai-01"
}
```

### 5.2 `TELEMETRY_BREACH` *(Server → Client; Echo-validated in Module 0)*
Emitted when sensor telemetry crosses configured threshold bounds. **Never contains raw worker PII** — only aggregated `exposed_workers_count`.
```json
{
  "type": "TELEMETRY_BREACH",
  "event_id": "evt-002",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:05Z",
  "sensor_id": "GEO-SENSOR-402",
  "metric_name": "slope_displacement",
  "reading_value": 12.4,
  "unit": "mm",
  "threshold_value": 10.0,
  "severity": "critical",
  "sector_id": "S4",
  "exposed_workers_count": 17
}
```
- `severity`: `"elevated" | "critical" | "extreme"`

### 5.3 `AGENT_THOUGHT` *(Server → Client)*
Streams anonymized reasoning checkpoints from each specialized agent.
```json
{
  "type": "AGENT_THOUGHT",
  "event_id": "evt-003",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:06Z",
  "agent_name": "RiskAnalyst",
  "step": "exposure_assessment",
  "summary": "Confirmed 17 anonymized personnel inside Sector S4 perimeter."
}
```
- `agent_name`: `"Perception" | "RiskAnalyst" | "RouteNavigator" | "FleetDispatcher" | "AuditSafety"`

### 5.4 `TOOL_CALL` *(Server → Client)*
Audits every deterministic solver or geospatial tool invocation executed by an agent.
```json
{
  "type": "TOOL_CALL",
  "event_id": "evt-004",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:07Z",
  "agent_name": "RouteNavigator",
  "tool_name": "compute_weighted_astar_route",
  "args_summary": "origin=HQ, target=S4, blocked_edges=1",
  "result_summary": "Path found via Bravo-2 bypass (24 nodes)",
  "latency_ms": 14.8
}
```

### 5.5 `ROUTE_COMPUTED` *(Server → Client)*
Delivers computed extraction path coordinates in GeoJSON `[lng, lat]` order.
```json
{
  "type": "ROUTE_COMPUTED",
  "event_id": "evt-005",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:08Z",
  "route_id": "route-bravo-2",
  "route_label": "BRAVO-2 (SANDUR BYPASS SH40)",
  "coordinates": [[76.55904, 15.09923], [76.54372, 15.08170]],
  "distance_km": 4.2,
  "eta_seconds": 210.0,
  "mode": "ground",
  "blocked_edges_count": 3,
  "contingency_type": "none"
}
```
- `mode`: `"ground" | "aerial"`
- `contingency_type`: `"none" | "aerial_fallback" | "staging_extraction"` (defaults to `"none"`; optional on clients for backward compatibility)

### 5.6 `HITL_REQUIRED` *(Server → Client)*
Pauses graph execution at the `hitl_gate` node and presents the primary-vs-alternate delta to a human `COMMANDER`.
```json
{
  "type": "HITL_REQUIRED",
  "event_id": "evt-006",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:09Z",
  "protocol_code": "HITL-409",
  "proposal_summary": "Primary route Alpha-4 blocked; reroute unit AMB-2 via Bravo-2.",
  "primary_vs_alternate_delta": {
    "primary_status": "SEVERED",
    "alternate_route_label": "BRAVO-2 (SANDUR BYPASS SH40)",
    "distance_delta_km": 1.8,
    "eta_delta_seconds": 85.0,
    "safety_notes": "Avoids 35m collision zone on Alpha-4 with verified road slope < 8%.",
    "contingency_type": "none",
    "responder_unit_label": "Ambulance 2"
  }
}
```
- `protocol_code`: Strictly locked to `"HITL-409"`.

### 5.7 `HITL_DECISION` *(Client → Server)*
Sent by the frontend when the `COMMANDER` approves or rejects and requests replanning.
```json
{
  "type": "HITL_DECISION",
  "event_id": "evt-007",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:12Z",
  "decision": "approve",
  "commander_note": "Bravo-2 verified clear via UAV feed; proceed."
}
```
- `decision`: `"approve" | "reject_replan"`

### 5.8 `DISPATCH_CONFIRMED` *(Server → Client)*
Emitted once the `hitl_gate` approves deployment and `dispatcher_and_audit` dispatches the assigned unit.
```json
{
  "type": "DISPATCH_CONFIRMED",
  "event_id": "evt-008",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:13Z",
  "unit_id": "AMB-2",
  "unit_label": "Ambulance 2",
  "route_id": "route-bravo-2",
  "authorized_by": "COMMANDER_ROLE"
}
```

### 5.9 `INCIDENT_RESOLVED` *(Server → Client)*
Final event carrying **genuinely measured** backend latencies and compliance audit IDs.
```json
{
  "type": "INCIDENT_RESOLVED",
  "event_id": "evt-009",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:25Z",
  "response_time_s": 20.4,
  "replan_latency_s": 1.9,
  "tool_calls_count": 6,
  "audit_id": "AUD-2026-0001",
  "workers_accounted": 42,
  "casualties": 0
}
```

### 5.10 `ERROR` *(Server → Client)*
Returned when validation, parsing, permissions, or graph solving encounters an error.
```json
{
  "type": "ERROR",
  "event_id": "evt-010",
  "incident_id": "inc-mine-01",
  "timestamp": "2026-12-07T16:00:26Z",
  "code": "SCHEMA_VALIDATION_ERROR",
  "message": "Invalid protocol event payload received over WebSocket.",
  "recoverable": true,
  "details": "Field 'agent_name' must be one of Perception, RiskAnalyst, RouteNavigator, FleetDispatcher, AuditSafety."
}
```
