# Status

The claims pilot is being built from `docs/PLAN.md`.

- `backend/`: the claims, policies, customers and reference records, read through the API. The records are in SQLite, in `backend/undercover.db`, filled from `data/` when the backend first starts. The API also records steps, decisions, sign-offs and payments, and refuses to pay more than $1,000 without a handler's sign-off.
- `agent/`: a hello-world agent
- `dashboard/`: one page that shows whether the backend is up
- `e2e/`: one test of that page

## Commands

- `npm run dev`: start the backend on port 8000 and the dashboard on port 5173
- `uv run -m backend.reset`: put the database back to its starting records
- `npm run check`: run every check
