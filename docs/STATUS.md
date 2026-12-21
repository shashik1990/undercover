# Status

The claims pilot is being built from `docs/PLAN.md`.

- `backend/`: the claims, policies, customers and reference records, read through the API. The records are in SQLite, in `backend/undercover.db`, filled from `data/` when the backend first starts. The API also records steps, decisions, sign-offs and payments, and refuses to pay more than $1,000 without a handler's sign-off.
- `agent/`: the UnderCover Agent. It reads a claim, the policy, the claim history and the policy wording, records a decision and pays what it's allowed to. Its instructions are in `backend/instructions.md`, and its tools work only on the claim in hand.
- `dashboard/`: the claims queue, each claim in full with the agent's decision, payment and steps, the sign-off for payouts over $1,000, and the agent's instructions, read only. The queue and the claim pages refresh every two seconds.
- `e2e/`: tests of the dashboard, on their own ports and database

## Commands

The agent needs the backend running and `OPENROUTER_API_KEY` in `.env`.

- `npm run dev`: start the backend on port 8000 and the dashboard on port 5173
- `uv run -m agent`: work every waiting claim, in queue order
- `uv run -m agent CLM-1001`: work one claim
- `uv run -m backend.reset`: put the database back to its starting records
- `npm run check`: run every check
