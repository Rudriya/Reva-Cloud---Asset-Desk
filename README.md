# Asset Desk

Asset Desk is a small hardware inventory app built for an engineering take-home challenge. It loads the supplied 560-row synthetic device dataset, supports inventory search and updates, and offers AI-assisted data-quality suggestions that require a person's approval.

## Run the complete app

Requirements: Docker Desktop with Docker Compose.

```sh
docker compose up --build
```

Open the frontend at <http://localhost:3000>. The API is at <http://localhost:8000> and its interactive documentation is at <http://localhost:8000/docs>. Compose waits for the API health check before starting the frontend. On first start, the API imports `data/devices.csv` into SQLite. A named Docker volume stores changes between restarts.

To reset the local database and reload the supplied CSV:

```sh
docker compose down -v
docker compose up --build
```

This reset deletes the local database volume.

## Run without Docker

Use two terminals from the project root. Python 3.12 or newer and Node.js 22 or newer are recommended.

Terminal 1 (start the API):

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cd backend
PYTHONPATH=. uvicorn app.main:app --reload --port 8000
```

Terminal 2 (start the frontend):

```sh
PORT=3001 node frontend/server.mjs
```

Open <http://localhost:3001>. Keep both terminal processes running. The frontend uses port 3001 locally to avoid conflicts with other apps; Compose uses port 3000.

## Features

- Search by asset tag, serial, model, assignee, country, and other device fields; filter by country, status, and type; sort and paginate results.
- View and edit device records, add a device, or append rows from a CSV file.
- Import validation checks required headers, asset tags, dates, non-negative costs, and warranty dates. Duplicate asset tags are skipped and reported. Download a blank CSV template from the import dialog.
- Dashboard counts by status and country, plus a data-quality issue list.
- AI assistant suggestions include a proposed value, reason, and confidence. Approve or reject each suggestion individually; generation never modifies a device by itself.
- API health indicator, loading/error feedback, help dialog, and empty states.

## API overview

- `GET /api/health`
- `GET /api/devices` — query, filters, sorting, and pagination
- `GET /api/devices/{asset_tag}` and `PUT /api/devices/{asset_tag}`
- `POST /api/devices` and `POST /api/devices/import`
- `GET /api/summary`, `GET /api/filters`, and `GET /api/issues`
- `POST /api/suggestions/generate`, `GET /api/suggestions`, and `POST /api/suggestions/{id}/decision`

## AI configuration and safety

Mock mode is the default and needs no credentials. It produces deterministic suggestions for recognized data patterns, so the app can be demonstrated offline. To use an OpenAI-compatible chat-completions endpoint, copy `.env.example` to `.env`, set `LLM_ENDPOINT`, `LLM_API_KEY`, and optionally `LLM_MODEL`, then run Compose. Keep `.env` private; it is ignored by Git.

The backend requests structured JSON and validates its fields, confidence range, and value length. Timeouts, provider errors, or malformed output fall back to a deterministic rule-based suggestion when available. The prompt treats device records as untrusted data. A human must approve a proposal before it updates a record.

## Architecture and decisions

- **Backend:** FastAPI and SQLite. SQLite keeps this take-home compact and makes local persistence straightforward.
- **Frontend:** Dependency-free HTML, CSS, and JavaScript served by a small Node.js HTTP server. The server proxies `/api` requests to FastAPI, so browser requests are same-origin.
- **Containers:** Separate backend and frontend images orchestrated by Compose. A health check gates frontend startup on API readiness.
- **Data:** The supplied `devices.csv` is the initial dataset. CSV uploads append data to the local database; duplicate asset tags are skipped. The app does not replace existing rows during import.
- **AI:** A narrow field-normalization request with validated output and human approval. Mock mode makes the feature runnable without a model key.

For a production service, I would add authentication and authorization, a durable audit log for edits and AI decisions, database migrations, stronger per-field domain validation, and browser-level accessibility tests.

## Tests

Run from the project root:

```sh
PYTHONPATH=backend pytest -q
```

The API tests cover CSV seeding and import, health, search and filtering, validation, summaries and issues, and approval/rejection behavior.

## Development notes

The project was developed with AI coding assistance and reviewed as a working implementation. The README, validation rules, tests, and application behavior should be checked and adapted for the intended environment before production use.

