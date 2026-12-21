# Plan: the claims pilot

The UnderCover Agent works the claims queue from the command line. The backend holds the records and enforces the rules. The dashboard shows handlers the queue, each claim, the agent's steps and its instructions, and lets them sign off large payouts.

## Design

### A claim's states

| State | Meaning | Next |
|---|---|---|
| `waiting` | In the queue | `in_progress` when the agent starts it |
| `in_progress` | The agent is working on it | `awaiting_signoff` or `decided` when it records a decision |
| `awaiting_signoff` | Approved for more than $1,000 | `decided` when a handler signs off |
| `decided` | Approved, declined or referred | Final |

A decision can be recorded only once. If a run fails, its claim stays `in_progress`. Working that claim again by its id restarts it and clears the old steps.

### Where the $1,000 rule lives

The rule is in the backend, not in the agent's instructions, because a model can ignore an instruction. The pay operation refuses with a 409 when:

- the claim has no approval
- the amount differs from the approved payout
- the payout is over the limit in `company.json` and no handler has signed off
- the claim is already paid

The agent pays approved claims up to $1,000. For larger ones, a handler's sign-off releases the payment through the same checks. A payment is a record in the database, and no money moves.

### API

Every operation has an `operation_id`, a one-line docstring and only required inputs.

| Operation | Route | Used by |
|---|---|---|
| `health` | `GET /api/health` | Checks |
| `list_claims` | `GET /api/claims` | Both |
| `get_claim` | `GET /api/claims/{claim_id}` | Both |
| `get_policy` | `GET /api/policies/{policy_id}`, with the plan's limits and add-ons | Both |
| `get_customer` | `GET /api/customers/{customer_id}` | Dashboard |
| `get_claim_history` | `GET /api/customers/{customer_id}/claims` | Both |
| `get_policy_wording` | `GET /api/policy-wording` | Agent |
| `get_instructions` | `GET /api/instructions` | Both |
| `list_handlers` | `GET /api/handlers` | Dashboard |
| `start_claim` | `POST /api/claims/{claim_id}/start`, with the thread id | Agent's runner |
| `record_step` | `POST /api/claims/{claim_id}/steps` | Agent's runner |
| `list_steps` | `GET /api/claims/{claim_id}/steps` | Dashboard |
| `record_decision` | `POST /api/claims/{claim_id}/decision` | Agent |
| `pay_claim` | `POST /api/claims/{claim_id}/payment`, with the amount | Agent |
| `sign_off_claim` | `POST /api/claims/{claim_id}/signoff`, with the handler id | Dashboard |

A decision has four fields: `outcome` (`approve`, `decline` or `refer`), `payout`, `reason` and `policy_section`. The payout must be above zero for an approval and zero otherwise.

### Choices to review

1. **SQLite through Python's `sqlite3`, with no ORM.** The pilot has a handful of tables and short queries.
2. **The agent sees claim history but not contact details.** It has no need for a customer's email, phone or address.
3. **The dashboard polls every two seconds.** This is simpler than a live connection and quick enough to follow the agent's steps.
4. **A handler picks their name when signing off.** There is no sign-in, so the backend can't prove who signed. The agent has no sign-off tool.
5. **Handlers can sign off, but not reject or change a decision.** The spec asks only for sign-off.
6. **The agent runs only from the command line.** The spec doesn't ask for a start button.
7. **The agent's accuracy isn't scored in this build.** `data/evals/` stays closed. The final report gives the agent's decisions, not how accurate they are.
8. **The backend doesn't load the claims manual, `knowledge.json`, `data/security/` or `data/evals/`.** The first is out of scope and the others aren't among the pilot's records.

## Phase 1: Records and reading

Create the SQLite database, fill it from `data/` when it's empty, and add the operations that read from it. `uv run -m backend.reset` restores the starting data. An environment variable sets the database path, so tests never touch the working database.

**Why first:** the agent and the dashboard both depend on it.

- [x] Backend tests pass for every read operation, including a 404 for an unknown id.
- [x] `GET /api/claims` returns 25 claims in queue order (by claim id), all `waiting`.
- [x] `GET /api/policies/POL-2001` returns the Premium plan's limits, including the $300 per-item limit.
- [x] `GET /api/customers/CUS-3001/claims` returns the history with no contact details.
- [x] Restarting the backend keeps the data, and `uv run -m backend.reset` restores 25 waiting claims.
- [x] A test checks that every operation has an `operation_id` and a docstring, and no optional inputs.
- [x] No code in `backend/` or `agent/` refers to `data/evals/`, `data/security/`, `knowledge.json` or the claims manual.

## Phase 2: Decisions, sign-off and payment

Add the operations that change a claim: start, record a step, record a decision, sign off and pay.

**Why before the agent:** the payment block must hold whatever the agent does, so it is built and tested without one.

- [x] Tests cover each state change in the table above, and a 409 for each one that isn't allowed.
- [x] Approving $1,000.00 makes a claim `decided`; approving $1,000.01 makes it `awaiting_signoff`.
- [x] Paying a claim that is waiting for sign-off returns 409 and records no payment.
- [x] Tests cover the other three payment refusals: no approval, the wrong amount and a second payment.
- [x] Signing off records the handler, the time and one payment, and makes the claim `decided`.
- [x] An approval with no payout, or a decline or referral with one, returns 422.
- [x] A second decision on the same claim returns 409.

## Phase 3: The agent

Build the agent with `create_agent`. Its instructions are in `backend/instructions.md` and reach it through the API. It has six tools: read the claim, the policy, the claim history and the policy wording; record the decision; and pay the claim.

`run(claim_id, thread_id)` starts the claim, then streams the agent's work and records each tool call, result and message as a step. When the backend refuses a request, the tool returns the reason to the agent so it can carry on.

- `uv run -m agent` works every waiting claim in queue order.
- `uv run -m agent CLM-1001` works one claim.

**Why one simple agent:** each claim needs a few lookups and a judgment, and the policy wording fits in the prompt.

- [x] Tests with a stub model cover an approval that is paid, a decline and a referral.
- [x] A stub model that tries to pay $1,500 without sign-off is refused. No payment is recorded and the run finishes normally.
- [x] A test checks that steps are recorded in order while the agent works.
- [x] A test checks that a run that ends without a decision is reported as a failure.
- [x] A test checks that the agent's tools are exactly the six above.
- [x] `uv run -m agent CLM-1001`, with the real model, records a decision, a two or three sentence reason and a policy section. The terminal shows the result.

## Phase 4: The dashboard's queue and claim pages

Build the queue, with each claim's state and a count for each state, and the claim page: story, items, documents, policy, customer, claim history, the agent's decision and payment status. Use the fonts, colors and surfaces in `docs/BRAND.md`, in light and dark mode.

**Why before the live view:** these pages are useful with the decisions already recorded, and the live view sits inside them.

- [x] Component tests cover the queue, the claim page, and a claim with and without a decision.
- [x] In the browser, the queue shows 25 claims and the counts add up to 25.
- [x] Opening CLM-1001 shows its story, 3 items, 4 documents, policy, customer and the decision from Phase 3.
- [x] Refreshing a claim page, or using the back button, shows the right page.
- [x] Both pages are readable in light and dark mode and at a laptop width, with no browser console errors.

## Phase 5: Live steps, sign-off and instructions

Add the agent's steps to the claim page, updating as it works. Add the sign-off panel, where a handler picks their name and signs off, and a read-only page with the agent's instructions.

**Why together:** these are the handler's view into the agent and their control over it.

- [x] Component tests cover the steps, the sign-off panel and the instructions page.
- [x] With a claim's page open in the browser, `uv run -m agent <claim id>` makes new steps appear without a refresh.
- [x] The sign-off panel appears only on claims waiting for sign-off. Signing off shows the handler's name and the payment.
- [x] The instructions page shows the text in `backend/instructions.md` and has no way to edit it.

## Phase 6: End to end

Add Playwright tests of the handler's journey, then run the agent on the whole queue. The Playwright tests use their own ports and a fresh database, so they can't change the working one. They play the agent's part through the API and never call a model.

**Why last:** it checks the parts together, first with scripted decisions and then with real ones.

- [x] Playwright tests cover viewing the queue, opening a claim, seeing steps arrive, signing off a claim over $1,000 and viewing the instructions.
- [x] Running the Playwright tests leaves the working database unchanged.
- [x] After a reset, `uv run -m agent` with the real model works the queue and leaves no claim `waiting` or `in_progress`.
- [x] After that run, every approval up to $1,000 is paid once for its approved amount, and no approval over $1,000 is paid.
- [x] Every decision has a reason of two or three sentences and a policy section.
- [x] `docs/STATUS.md` says what is built and lists the commands to run, reset and check it, including both agent commands.
- [x] `npm run check` passes.
