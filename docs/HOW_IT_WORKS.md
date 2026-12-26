# How the UnderCover pilot works

A guide to the code for anyone new to Python or to this project. It follows one claim from the queue to a payment, then covers each part in turn. `docs/STATUS.md` has the commands, and `docs/SPEC.md` has what the business asked for.

## Contents

1. [The big picture](#1-the-big-picture)
2. [What starts when](#2-what-starts-when)
3. [Python you'll meet in this code](#3-python-youll-meet-in-this-code)
4. [The backend](#4-the-backend)
5. [The agent](#5-the-agent)
6. [One claim from start to finish](#6-one-claim-from-start-to-finish)
7. [The dashboard](#7-the-dashboard)
8. [The tests and checks](#8-the-tests-and-checks)
9. [Where to change things](#9-where-to-change-things)
10. [Glossary](#10-glossary)

## 1. The big picture

The product has three parts that run as separate programs and talk to each other only over HTTP:

```
                    +-------------------------+
   handlers  --->   |  Dashboard (React)      |   http://localhost:5173
   in a browser     |  dashboard/             |
                    +-----------+-------------+
                                | /api/... requests, every 2 seconds
                                v
                    +-------------------------+       +----------------------+
                    |  Backend (FastAPI)      | <---> |  SQLite database     |
                    |  backend/               |       |  backend/undercover.db|
                    +-----------+-------------+       +----------------------+
                                ^       http://localhost:8000
                                | the same /api/... requests
                    +-----------+-------------+       +----------------------+
   you, in a        |  Agent (LangChain)      | <---> |  Model on OpenRouter |
   terminal  --->   |  agent/                 |       |  openai/gpt-6-luna   |
                    +-------------------------+       +----------------------+
```

- **The backend** holds every record and enforces the rules. It's the only part that touches the database.
- **The agent** decides claims. It reads and writes only through the backend's API, the same way the dashboard does.
- **The dashboard** shows handlers the queue, each claim, the agent's steps and its instructions, and lets them sign off large payouts.
- **`data/`** holds UnderCover's records as JSON and Markdown files. The backend copies them into the database the first time it starts.

The most important design choice: **the rules live in the backend, not in the agent.** The model is told to wait for sign-off on payouts over $1,000, but it doesn't have to obey for the rule to hold. If it tries to pay early, the backend refuses.

## 2. What starts when

| Command | What runs | Stops when |
|---|---|---|
| `npm run dev` | The backend on port 8000 and the dashboard on port 5173, side by side | You press Ctrl+C |
| `uv run -m agent` | The agent, once for each waiting claim, in queue order | The last claim is done |
| `uv run -m agent CLM-1001` | The agent, on that one claim | The claim is done |
| `uv run -m backend.reset` | A short script that puts the database back to its starting records | Straight away |
| `npm run check` | Every test and check (section 8) | All checks finish |

`npm run dev` doesn't run the agent. Claims stay `waiting` until you run one of the agent commands in a second terminal, with the backend still running in the first.

`npm run dev` is defined in `package.json` under `scripts`. It uses a tool called `concurrently` to start two commands at once:

- `uv run -m uvicorn backend.main:app --reload --reload-dir backend` starts the backend. **uvicorn** is the web server, and `backend.main:app` means "the `app` object in `backend/main.py`". `--reload` restarts the server when a Python file in `backend/` changes.
- `vite dashboard` starts the dashboard's development server. **Vite** serves the React code to the browser and passes any request starting `/api` on to the backend.

## 3. Python you'll meet in this code

These are the parts of Python the code uses, with an example of each from the project.

### uv and `uv run`

**uv** manages Python and the project's packages. `uv sync` installs everything in `pyproject.toml` into a folder called `.venv`, and `uv run <command>` runs the command with that folder's Python. Always use `uv run`, never `python3` directly, so you get the right versions.

### Modules, packages and imports

- A **module** is one `.py` file. `backend/reset.py` is the module `backend.reset`.
- A **package** is a folder of modules with an `__init__.py` file in it. `backend/` and `agent/` are packages.
- `from agent.tools import get, post` loads `agent/tools.py` and makes its `get` and `post` functions available in the current file.

### `python -m` and `__main__.py`

`uv run -m <name>` runs a module as a program:

- If `<name>` is a file, such as `backend.reset`, Python runs that file.
- If `<name>` is a package, such as `agent`, Python runs the package's `__main__.py`. That's why `uv run -m agent` runs `agent/__main__.py`.

When a file is run as a program, Python sets its `__name__` variable to `"__main__"`. So this line, at the bottom of `agent/__main__.py`, means "do this only when run from the command line, not when imported":

```python
if __name__ == "__main__":
    sys.exit(1 if main(sys.argv[1:]) else 0)
```

`sys.argv` is the list of words on the command line. For `uv run -m agent CLM-1001`, `sys.argv[1:]` is `["CLM-1001"]`.

### Why `agent/` has `main.py` and `__main__.py`

- `agent/main.py` is **the agent itself**: `run(claim_id, thread_id)` works one claim. Its name is ordinary; it came with the starting skeleton.
- `agent/__main__.py` is **the command line**: it picks the claims, calls `run()` for each, and prints the results.

Keeping them apart means other code and the tests can import `run()` without starting a queue run.

### Functions, type hints and docstrings

```python
def waiting_claims() -> list[str]:
    """Return the ids of the claims that are waiting, in queue order."""
```

- `def` defines a function.
- `-> list[str]` is a **type hint**: this function returns a list of strings. Python doesn't enforce hints when it runs, but **pyright** checks them as part of `npm run check`.
- The text in triple quotes is a **docstring**, describing what the function does. In this project docstrings do real work: FastAPI shows them in the API documentation, and LangChain sends a tool's docstring to the model as the tool's description.

### Dictionaries and lists

Most data here is JSON, which Python reads as **dictionaries** (`{"claim_id": "CLM-1001", "status": "waiting"}`) and **lists** (`[...]`). `claim["status"]` reads the `status` key of a dictionary.

### List comprehensions

A short way to build one list from another:

```python
[c["claim_id"] for c in get("/api/claims") if c["status"] == "waiting"]
```

Read it as: *for each claim `c` in the queue, if it's waiting, keep its id.* The same as a plain loop:

```python
ids = []
for c in get("/api/claims"):
    if c["status"] == "waiting":
        ids.append(c["claim_id"])
```

### f-strings

`f"/api/claims/{claim_id}/start"` puts the value of `claim_id` into the string. `f"${payout:,.2f}"` formats a number as money, such as `$1,500.00`.

### `with` blocks

`with database() as db:` opens something, lets the indented code use it, and always closes it afterwards, even if there's an error. The backend uses it for database transactions, and the agent uses it for HTTP connections.

### Decorators

A line starting with `@` just above a function changes what the function does:

- `@router.get("/{claim_id}", operation_id="get_claim")` in the backend turns a function into an API route.
- `@tool` in the agent turns a function into a tool the model can call.

### Exceptions

`raise HTTPException(409, "...")` stops the function and makes FastAPI send an error response with that status and message. The code handles exceptions only where it has to, as `docs/CODE_STANDARDS.md` asks.

### `.env` and environment variables

`.env` holds your secrets, such as `OPENROUTER_API_KEY`. It's never committed to git. `load_dotenv()` in `agent/main.py` reads it, and `os.environ["OPENROUTER_API_KEY"]` gets the value. The code also reads two optional variables:

- `MODEL_NAME`: use a different model, such as `openrouter/free`
- `UNDERCOVER_DB`: use a different database file. The tests use this to keep away from your real database.

## 4. The backend

### Files

| File | What it holds |
|---|---|
| `backend/main.py` | Creates the FastAPI `app`, connects the routes, and sets up the database at startup |
| `backend/database.py` | The tables, the `database()` transaction, and loading `data/` |
| `backend/claims.py` | The claims routes: list, read, start, steps, decision, payment and sign-off |
| `backend/records.py` | The other routes: policies, customers, claim history, handlers, policy wording and instructions |
| `backend/models.py` | The shape of everything the API takes and returns, as Pydantic models |
| `backend/reset.py` | The `uv run -m backend.reset` script |
| `backend/instructions.md` | The agent's instructions, served by the API |

### Startup

1. uvicorn imports `backend/main.py`, which creates `app = FastAPI(...)` and adds the routes from `claims.py` and `records.py`.
2. Before the first request, FastAPI runs `lifespan()`, which calls `set_up()` in `database.py`.
3. `set_up()` creates any missing tables. If the `claims` table is empty, it calls `fill()`, which copies `data/customers.json`, `data/policies.json` and `data/claims.json` into the database. Every claim starts as `waiting`.

The database is a single file, `backend/undercover.db`. It survives restarts, and `uv run -m backend.reset` drops the tables and fills them again.

### The tables

| Table | One row per | Key columns |
|---|---|---|
| `customers` | customer | `customer_id`, and `data`: the whole record as JSON |
| `policies` | policy | `policy_id`, `data` |
| `claims` | claim | `claim_id`, `data`, `status`, and `thread_id` from the last run |
| `steps` | step of the agent's work | `claim_id`, `kind`, `name`, `content`, `created_at` |
| `decisions` | decided claim | `outcome`, `payout`, `reason`, `policy_section` |
| `signoffs` | signed-off claim | `handler_id`, `handler_name`, `signed_off_at` |
| `payments` | paid claim | `amount`, `paid_at` |

`decisions`, `signoffs` and `payments` use `claim_id` as their **primary key**, so the database itself makes sure a claim has at most one of each. Customers, policies and claims are stored whole as JSON, because the pilot only ever reads them whole.

Some records aren't in the database, because nothing changes them. The backend reads them from `data/` on each request: `plans.json`, `handlers.json`, `company.json` (which holds the $1,000 limit) and `policy_wording.md`. It never loads `data/evals/`, the claims manual or `data/security/`.

### Transactions

Every route opens the database with `with database() as db:`. `database()` starts a transaction with `BEGIN IMMEDIATE`, which makes other writers wait until it's done. It commits at the end of the block. If the code raises an error inside the block, the connection closes without committing, so a half-made change is never saved.

### The API

Every route has an `operation_id` (its name), a one-line docstring and no optional inputs, as `docs/TECH_STACK.md` requires. With the backend running, http://localhost:8000/docs lists them all and lets you try each one.

| Operation | Route | What it does |
|---|---|---|
| `health` | `GET /api/health` | Says the backend is up |
| `list_claims` | `GET /api/claims` | The queue, in claim id order, with each claim's status and decision |
| `get_claim` | `GET /api/claims/{claim_id}` | One claim in full, with its decision, sign-off and payment |
| `get_policy` | `GET /api/policies/{policy_id}` | A policy, with its plan's limits and add-ons filled in from `plans.json` |
| `get_customer` | `GET /api/customers/{customer_id}` | Contact details, for the dashboard |
| `get_claim_history` | `GET /api/customers/{customer_id}/claims` | Earlier claims, with no contact details |
| `list_handlers` | `GET /api/handlers` | The claims handlers |
| `get_policy_wording` | `GET /api/policy-wording` | The policy wording |
| `get_instructions` | `GET /api/instructions` | The agent's instructions |
| `start_claim` | `POST /api/claims/{claim_id}/start` | Marks a claim `in_progress` and clears old steps |
| `list_steps` | `GET /api/claims/{claim_id}/steps` | The agent's steps, in order |
| `record_step` | `POST /api/claims/{claim_id}/steps` | Saves one step |
| `record_decision` | `POST /api/claims/{claim_id}/decision` | Saves the decision and moves the claim on |
| `pay_claim` | `POST /api/claims/{claim_id}/payment` | Records a payment, if the rules allow it |
| `sign_off_claim` | `POST /api/claims/{claim_id}/signoff` | A handler's sign-off, which also releases the payment |

### What a request goes through

Take `POST /api/claims/CLM-1003/payment` with the body `{"amount": 3750}`:

1. FastAPI matches the route to `pay_claim()` in `claims.py`, and takes `claim_id = "CLM-1003"` from the path.
2. It checks the body against `PaymentInput` in `models.py`. If `amount` is missing or isn't a number, it replies **422** without running the function.
3. `pay_claim()` opens a transaction, loads the claim with `load_claim()`, and calls `pay()`.
4. `pay()` checks the rules, in this order. The first rule that fails sends **409** with the reason:
   - the claim is approved
   - it isn't already paid
   - if the payout is over the limit in `company.json`, a handler has signed off
   - the amount is exactly the approved payout
5. If every check passes, it inserts a row in `payments`, and the transaction commits.
6. FastAPI turns the returned `Claim` into JSON and replies **200**.

The status codes you'll see:

| Code | Meaning here |
|---|---|
| 200 | Done |
| 204 | Done, with nothing to send back (saving a step) |
| 403 | The handler isn't allowed to sign off payouts |
| 404 | No such claim, policy, customer or handler |
| 409 | The claim's status or the payment rules don't allow it |
| 422 | The request's data is wrong, such as an approval with a $0 payout |

### A claim's status

```
waiting --start--> in_progress --decision, payout up to $1,000--> decided
                        |
                        +--------decision, payout over $1,000--> awaiting_signoff --sign-off--> decided
```

- `start_claim` works from `waiting`, or from `in_progress` to restart a run that failed.
- `record_decision` works only from `in_progress`, so a decision is made once and is final.
- Declines and referrals always go to `decided`, since their payout is $0.
- `sign_off_claim` works only from `awaiting_signoff`. It records the handler and pays the claim in the same transaction, through the same `pay()` checks.

### Pydantic models

`models.py` describes each request and response as a class, such as:

```python
class DecisionInput(BaseModel):
    outcome: Outcome          # "approve", "decline" or "refer"
    payout: Money             # a number, rounded to cents
    reason: str = Field(min_length=1)
    policy_section: str = Field(min_length=1)
```

**Pydantic** checks incoming data against these classes, and FastAPI uses them to write the API documentation. `DecisionInput` also checks that an approval has a payout above zero and that a decline or referral has none.

## 5. The agent

`docs/AGENT_INTERNALS.md` follows the agent line by line, including what LangChain and LangGraph do inside their own code.

### Files

| File | What it holds |
|---|---|
| `agent/__main__.py` | The command line: picks claims, runs the agent on each, prints results |
| `agent/main.py` | `run()`, which works one claim; `model()`, which picks the model; `steps_in()`, which turns messages into steps |
| `agent/tools.py` | The six tools, and `get`/`post`, the helpers that call the backend |
| `backend/instructions.md` | The instructions the model follows, fetched from the API on each run |

### The command: `agent/__main__.py`

`main(claim_ids)` does this:

1. If you named claims, it works those. Otherwise `waiting_claims()` asks the backend for the queue and keeps the `waiting` ones. Decided claims, claims waiting for sign-off and claims stuck `in_progress` are skipped.
2. For each claim, it calls `run(claim_id, str(uuid4()))`. `uuid4()` makes a new random id for the run's thread.
3. It prints `report(claim)`: the outcome, the payout, whether it's paid, the reason and the policy section.
4. It counts a claim as failed if it has no decision, or if it was approved within the limit and not paid.

The program exits with code 0 if nothing failed and 1 otherwise, so a script can tell whether the run went well.

### One claim: `run()` in `agent/main.py`

```python
def run(claim_id, thread_id, llm=None):
    started = post(f"/api/claims/{claim_id}/start", {"thread_id": thread_id})
    ...
    agent = create_agent(
        llm or model(),
        tools=tools_for(started.json()),
        system_prompt=get("/api/instructions")["text"],
    )
    updates = agent.stream({"messages": [...]}, config={...}, stream_mode="updates")
    for update in updates:
        ...save each step...
    return get(f"/api/claims/{claim_id}")
```

1. **Start the claim.** If the backend refuses, for example because the claim is already decided, `run()` raises an error with the backend's reason.
2. **Build the agent** with LangChain's `create_agent`, which takes three things:
   - **the model**, from `model()`
   - **the tools**, from `tools_for()`, made for this claim only
   - **the system prompt**, the text of `backend/instructions.md`
3. **Run it.** The first message is just `Work claim CLM-1001.`
4. **Save each step** as it happens, so the dashboard can show it.
5. **Return the claim** as the agent left it.

The `llm` argument is there for the tests, which pass in a stub model. In normal use it's `None`, and `model()` is used.

### The model

`model()` makes a `ChatOpenAI` client pointed at OpenRouter, which can reach many providers' models through one API. It uses `openai/gpt-6-luna` with low reasoning effort, or the model named in `MODEL_NAME`.

### The agent loop

`create_agent` runs a loop:

```
the model reads the conversation so far
  -> it either asks to call one or more tools ...
       -> LangChain runs the tools, adds their results to the conversation, and loops
  -> ... or it replies with plain text, and the loop ends
```

**The model chooses which tools to call and in what order.** The code doesn't script it; the instructions guide it. A typical run:

1. `get_claim`, `get_policy`, `get_claim_history` and `get_policy_wording`, often all at once
2. `record_decision`
3. `pay_claim`, for an approval
4. A one-sentence summary, which ends the loop

`MAX_STEPS = 50` stops a run that loops for too long, so a confused model can't run up a large bill.

### The tools: `agent/tools.py`

`tools_for(claim)` defines six functions inside itself and returns them as a list. Because they're defined inside, each one can use `claim`. **The tools work on this claim only:** the model can't ask for another customer's history or pay a different claim, because the tools don't take a claim id.

| Tool | Calls | Returns to the model |
|---|---|---|
| `get_claim` | `GET /api/claims/{id}` | The claim, with story, items and documents |
| `get_policy` | `GET /api/policies/{policy_id}` | The trip, the plan's limits and the add-ons |
| `get_claim_history` | `GET /api/customers/{customer_id}/claims` | Earlier claims |
| `get_policy_wording` | `GET /api/policy-wording` | The policy wording |
| `record_decision` | `POST .../decision` | What to do next, such as `Recorded. The claim is not paid yet: now pay $420.00.` |
| `pay_claim` | `POST .../payment` | `Paid $420.00.`, or the refusal |

How a tool looks to the model: LangChain reads the function's **name**, **docstring** and **type hints**, and sends them to the model as a description and a list of arguments. For `record_decision`, the type hint `Literal["approve", "decline", "refer"]` tells the model the only three values it may use.

**Refusals go back to the model as text**, such as `Refused: The payout on CLM-1003 needs a handler's sign-off first.` They don't crash the run, so the model can read the reason and carry on, as the instructions tell it to.

### Saving the steps

`agent.stream(..., stream_mode="updates")` hands back each new message as soon as the loop makes it. `steps_in()` turns each one into steps:

| Message | Step kind | Example |
|---|---|---|
| The model asks for a tool | `tool_call` | `get_policy`, `{}` |
| A tool's result | `tool_result` | `get_policy`, the policy as JSON |
| The model's text | `message` | `Approved and paid $420 under section 3.` |

Each step is saved with `POST /api/claims/{id}/steps`, while the agent is still working.

### The thread id

Each run gets a new thread id, which is saved on the claim and passed to the agent. Nothing reads it back yet: the pilot's agent has no memory between runs.

## 6. One claim from start to finish

CLM-1003 is an emergency medical claim for $3,800. Here's what happens when you run `uv run -m agent CLM-1003`:

1. `agent/__main__.py` reads `CLM-1003` from the command line and calls `run("CLM-1003", "<new id>")`.
2. `run()` posts to `/start`. The backend checks the claim is `waiting`, sets it to `in_progress` and clears any old steps. On the dashboard, the claim turns blue within two seconds.
3. `run()` fetches the instructions, builds the agent and sends `Work claim CLM-1003.`
4. The model asks for the four reading tools. LangChain runs them; each one calls the backend, and the results go back to the model. Eight steps appear on the dashboard.
5. The model works it out: a sudden injury during the trip, the bill and medical records attached, a $50 deductible on the Premium plan, so $3,750. It calls `record_decision` with `approve`, `3750`, a reason and `7. Emergency Medical`.
6. The backend saves the decision. $3,750 is over the $1,000 limit, so it sets the claim to `awaiting_signoff`, and the tool tells the model a handler must sign off.
7. The model may still try `pay_claim`. If it does, the backend replies 409, and the model gets `Refused: ...needs a handler's sign-off first.`
8. The model replies with a summary sentence, and the loop ends.
9. `run()` fetches the claim and returns it. The terminal shows `CLM-1003: approve $3,750.00, waiting for sign-off`, the reason and the policy section.
10. Later, a handler opens CLM-1003 in the dashboard, picks their name and clicks **Sign off and pay $3,750.00**. The backend records the sign-off and the payment together, and the claim becomes `decided`.

For a claim of $1,000 or less, step 6 sets the status straight to `decided`, and the model pays the claim itself in step 7.

## 7. The dashboard

The dashboard is written in **TypeScript**, JavaScript with types, using **React**, a library for building pages from components.

### How it loads

1. The browser loads `dashboard/index.html`, which loads `src/main.tsx`.
2. `main.tsx` puts the `App` component into the page.
3. `App.tsx` reads the part of the address after `#` and shows one page:

| Address | Page | File |
|---|---|---|
| `#/` | The claims queue | `Queue.tsx` |
| `#/claims/CLM-1001` | One claim | `ClaimPage.tsx` |
| `#/instructions` | The agent's instructions | `Instructions.tsx` |

### Files

| File | What it holds |
|---|---|
| `api.ts` | The types of the API's data, and one function to fetch each kind of record |
| `useData.ts` | `useData()`, which fetches data and, if asked, fetches it again every 2 seconds |
| `Queue.tsx` | The counts for each status and the table of claims |
| `ClaimPage.tsx` | Lays out one claim's panels |
| `DecisionPanel.tsx` | The decision, reason, payment and sign-off |
| `SignOffPanel.tsx` | The handler list and the sign-off button, shown only while a claim waits for sign-off |
| `StepsPanel.tsx` | The agent's steps, each tool call paired with its result |
| `ClaimRecords.tsx` | The items, documents, policy, customer and claim history panels |
| `ui.tsx`, `format.ts` | Small shared parts: panels, status chips, money and dates |
| `ThemeToggle.tsx` | The Dark mode checkbox, which remembers the choice in the browser |
| `styles.css` | The look, from `docs/BRAND.md`, in light and dark mode |

### How it stays up to date

There's no live connection to the backend. The queue, the claim and the steps are fetched again **every two seconds** (`useData(..., true)`). That's how the agent's steps appear without a refresh. Records that don't change, such as the policy, are fetched once.

In development, the dashboard runs on port 5173 and the backend on port 8000. Vite passes on every request that starts with `/api` to the backend (`dashboard/vite.config.ts`), so the dashboard's code just asks for `/api/claims`.

`api.ts` repeats the shapes of the backend's Pydantic models by hand. If you change a model in `backend/models.py`, change `api.ts` to match.

## 8. The tests and checks

`npm run check` runs everything, and must pass before work is handed over:

| Check | What it checks | Where |
|---|---|---|
| ruff format, ruff check | Python formatting and common mistakes | `backend/`, `agent/` |
| pyright | Python type hints | `backend/`, `agent/` |
| pytest | Python tests, with at least 80% of lines covered | `backend/tests/`, `agent/tests/` |
| Prettier, ESLint | TypeScript formatting and common mistakes | `dashboard/`, `e2e/` |
| tsc | TypeScript types | `dashboard/`, `e2e/` |
| vitest | Dashboard tests, with at least 80% of statements covered | `dashboard/src/*.test.tsx` |
| Playwright | End-to-end tests in a real browser | `e2e/` |

A **pre-commit hook**, set up by `lefthook.yml`, runs the formatting, lint, type and unit test checks on every `git commit`, and stops the commit if they fail.

### How the tests stay away from your data and your API key

- **Backend tests** set `UNDERCOVER_DB` to a new temporary file for each test (`backend/tests/conftest.py`), and call the API with FastAPI's `TestClient`, without starting a server.
- **Agent tests** never call a model. `StubModel` replays a script of replies, such as "call `get_claim`", then "call `record_decision`", then "Done." The tests then check what reached the backend. The agent's HTTP client is swapped for a `TestClient`, so no backend needs to be running either.
- **Dashboard tests** swap the browser's `fetch` for `stubBackend()` in `fixtures.ts`, which answers with fixed records.
- **End-to-end tests** start their own backend on port 8100 and dashboard on port 5273, with a fresh database at `e2e/e2e.db` (`playwright.config.ts`). They play the agent's part by calling the API directly, so they never call a model either.

## 9. Where to change things

| To change | Edit | Then |
|---|---|---|
| What the agent is told | `backend/instructions.md` | The next run uses it. No restart needed. |
| The model | `MODEL_NAME` in `.env` | The next run uses it |
| The $1,000 sign-off limit | `payout_approval_limit` in `data/company.json` | It applies to the next decision |
| Plan limits | `data/plans.json` | They apply straight away |
| Claims, policies or customers | `data/*.json` | Run `uv run -m backend.reset` |
| A tool | `agent/tools.py`, and `test_the_agent_has_six_tools` in `agent/tests/test_agent.py` | Run `npm run check` |
| An API route | `backend/claims.py` or `backend/records.py`, with a model in `backend/models.py`, and `dashboard/src/api.ts` if the dashboard uses it | Run `npm run check` |

Common problems:

- **`httpx.ConnectError` when running the agent:** the backend isn't running. Start `npm run dev` first.
- **`RuntimeError: Refused: CLM-1001 is decided`:** a decision is final. Run `uv run -m backend.reset` to start over.
- **A claim stuck `in_progress`:** a run failed partway. Run `uv run -m agent <claim id>` to start it again.
- **`FAILED: approved ... but not paid`:** the agent forgot to pay. Pay the claim with `pay_claim` at http://localhost:8000/docs.
- **The dashboard says "This can't be loaded right now":** the backend isn't running or has stopped. The page tries again every two seconds.

## 10. Glossary

| Term | Meaning |
|---|---|
| API | The set of routes the backend offers, such as `GET /api/claims` |
| Route | One address and method on the API, handled by one function |
| HTTP status code | A number in every response saying how it went: 200 done, 404 not found, 409 not allowed now, 422 bad data |
| JSON | The text format the parts use to send data to each other |
| FastAPI | The Python library the backend is built with |
| uvicorn | The web server that runs the FastAPI app |
| Pydantic | The library that checks data against classes in `models.py` |
| SQLite | A database kept in a single file |
| Transaction | A group of database changes saved all together or not at all |
| LangChain | The library the agent is built with. `create_agent` runs the loop of model calls and tool calls. |
| OpenRouter | A service that gives one API to many companies' models |
| Model | The AI language model that reads the claim and decides it |
| Tool | A function the model can ask to have run, such as `get_policy` |
| System prompt | The instructions given to the model before the conversation starts |
| Stub model | A stand-in for the model in tests, which gives scripted replies |
| Thread id | A label for one run of the agent |
| React | The library the dashboard's pages are built with |
| Component | One piece of a React page, such as `DecisionPanel` |
| Vite | The tool that serves the dashboard during development |
| Polling | Asking the backend for fresh data on a timer, every two seconds here |
| uv | The tool that installs Python packages and runs Python for this project |
