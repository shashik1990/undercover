# Status

The claims pilot is built, following `docs/PLAN.md`. `docs/HOW_IT_WORKS.md` explains how the code fits together. `docs/AGENT_INTERNALS.md` follows the agent line by line, into LangChain's own code.

- `backend/`: FastAPI over UnderCover's records, in SQLite. The database is `backend/undercover.db`, or the path in `UNDERCOVER_DB`, and it's filled from `data/` when the backend first starts. It records steps, decisions, sign-offs and payments, and refuses to pay more than $1,000 without a handler's sign-off.
- `agent/`: the UnderCover Agent. It reads a claim, the policy, the claim history and the policy wording, records a decision and pays what it's allowed to. Its instructions are in `backend/instructions.md`, and its tools work only on the claim in hand.
- `dashboard/`: the claims queue, each claim in full with the agent's decision, payment and steps, the sign-off for payouts over $1,000, and the agent's instructions, read only. The queue and the claim pages refresh every two seconds. A Dark mode checkbox at the top of every page switches the theme. It follows the computer's setting until a handler changes it, then the browser remembers their choice.
- `e2e/`: tests of the dashboard, on their own ports and database, with no model calls.

## Commands

- `npm run dev`: start the backend on port 8000 and the dashboard on http://localhost:5173
- `uv run -m agent`: work every waiting claim, in queue order
- `uv run -m agent CLM-1001`: work one claim
- `uv run -m backend.reset`: put the database back to its starting records
- `npm run check`: run every check

The agent needs the backend running and `OPENROUTER_API_KEY` in `.env`.

## Good to know

- If a run fails, its claim stays in progress and `uv run -m agent` passes over it. Run the agent on that claim by its id to start it again.
- If the agent approves a claim and doesn't pay it, the command says so. Pay it with `pay_claim` on http://localhost:8000/docs.
- A decision is final. To work a decided claim again, reset the database.
- There is no sign-in, so the backend can't prove who signed off a payout.
- The agent's decisions haven't been scored against the handlers' own.
