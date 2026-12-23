# Inside the UnderCover Agent

What happens, line by line, from typing `uv run -m agent CLM-1003` to the claim being decided. It covers the Python in this project and what LangChain and LangGraph do inside their own code, naming the functions they use.

`docs/HOW_IT_WORKS.md` gives the overview of the whole product. This document goes deeper on the agent alone.

## Before you start

**Library versions.** The internals described here are from the versions installed when this was written. Line numbers in library files change between versions; the function names change less often.

| Package | Version | What it gives this project |
|---|---|---|
| `langchain` | 1.4.2 | `create_agent` |
| `langgraph` | 1.2.12 | The graph engine that runs the agent, and `ToolNode` |
| `langchain-core` | 1.6.5 | Messages, `@tool`, `BaseTool`, `BaseChatModel` |
| `langchain-openai` | installed with the above | `ChatOpenAI`, the client for OpenRouter |
| `httpx` | installed with the above | Sends the agent's HTTP requests to the backend |

To check the versions yourself: `uv pip show langchain langgraph langchain-core`.

**Where the library files are.** Paths such as `langchain/agents/factory.py:1454` are inside the project's virtual environment:

- Mac: `.venv/lib/python3.12/site-packages/`
- Windows: `.venv\Lib\site-packages\`

So `langchain/agents/factory.py:1454` means line 1454 of `.venv/lib/python3.12/site-packages/langchain/agents/factory.py`. In VS Code or Cursor, Ctrl+click (Cmd+click on a Mac) on a name such as `create_agent` in `agent/main.py` to open its source.

**Paths in this project** are written from the repository root, such as `agent/main.py:59`.

## Contents

1. [The whole journey at a glance](#1-the-whole-journey-at-a-glance)
2. [Starting the program: `agent/__main__.py`](#2-starting-the-program-agent__main__py)
3. [Working one claim: `run()` line by line](#3-working-one-claim-run-line-by-line)
4. [The tools: `agent/tools.py`](#4-the-tools-agenttoolspy)
5. [What `@tool` does inside LangChain](#5-what-tool-does-inside-langchain)
6. [What `create_agent` builds](#6-what-create_agent-builds)
7. [What `agent.stream()` does](#7-what-agentstream-does)
8. [Inside one model call](#8-inside-one-model-call)
9. [Inside one tool call](#9-inside-one-tool-call)
10. [How the conversation history grows](#10-how-the-conversation-history-grows)
11. [How the run ends](#11-how-the-run-ends)
12. [A real run, update by update](#12-a-real-run-update-by-update)
13. [The thread id](#13-the-thread-id)
14. [Reference: every function in the chain](#14-reference-every-function-in-the-chain)
15. [Exploring it yourself](#15-exploring-it-yourself)

## 1. The whole journey at a glance

```
uv run -m agent CLM-1003
 |
 |  Python runs agent/__main__.py
 v
main(["CLM-1003"])                                     agent/__main__.py:36
 |
 v
run("CLM-1003", "<new thread id>")                     agent/main.py:54
 |-- POST /api/claims/CLM-1003/start   (backend marks it in_progress, returns the claim)
 |-- tools_for(claim)                  (six tools tied to this claim)
 |-- GET /api/instructions             (the system prompt)
 |-- create_agent(model, tools, system_prompt)        LangChain builds a graph:
 |                                                     START -> model <-> tools -> END
 |-- agent.stream(...)                 (a generator: nothing runs yet)
 |
 |-- for update in updates:            each turn runs the next step of the graph
 |      model step:  send the whole history to OpenRouter, get a reply
 |      tools step:  run each tool the reply asked for, one task per call
 |      ...          repeat until the model replies with no tool calls
 |      each new message -> steps_in() -> POST /api/claims/CLM-1003/steps
 |
 '-- GET /api/claims/CLM-1003          (the claim as the backend now has it)
 |
 v
report(claim) printed, exit code set                   agent/__main__.py:22, :47
```

There are three layers, each with one job:

| Layer | Decides | Where |
|---|---|---|
| This project's Python | **Which** claims to work, and records each step | `agent/__main__.py`, `agent/main.py` |
| LangChain and LangGraph, steered by the model | **What** to do on each claim: which tools to call, and the decision | Inside the libraries |
| The backend | What's **allowed**: it refuses anything the rules forbid | `backend/claims.py` |

## 2. Starting the program: `agent/__main__.py`

### `uv run -m agent`

- **`uv run`** runs a command with the project's own Python and packages, from `.venv`, which `uv sync` creates from `pyproject.toml`.
- **`-m agent`** tells Python to run the module `agent` as a program. `agent` is a **package**, a folder with an `__init__.py` in it, and Python can't run a folder. So for a package it runs the file `__main__.py` inside it: `agent/__main__.py`. Without that file you'd get: `No module named agent.__main__; 'agent' is a package and cannot be directly executed`.
- For a single file, such as `uv run -m backend.reset`, Python runs that file, `backend/reset.py`.

### `__name__ == "__main__"`

```python
if __name__ == "__main__":                       # agent/__main__.py:47
    sys.exit(1 if main(sys.argv[1:]) else 0)     # agent/__main__.py:48
```

Every Python file has a variable called `__name__`. When the file is **run as the program**, Python sets it to `"__main__"`. When the file is **imported**, it's the module's name, `"agent.__main__"`. So this `if` means "only when run from the command line". The tests import this file to test `main()` and `report()`, and importing it doesn't start working the queue.

- `sys.argv` is the list of words on the command line. For `uv run -m agent CLM-1003` it's roughly `["…/agent/__main__.py", "CLM-1003"]`, so `sys.argv[1:]`, everything after the first item, is `["CLM-1003"]`.
- `sys.exit(code)` ends the program with an **exit code**: 0 means success and 1 means something failed. Scripts and CI systems read it.
- `1 if main(...) else 0` is Python's one-line `if`: `main()` returns the number of failed claims, and any number other than 0 counts as true.

### Why there's a `main.py` and a `__main__.py`

| File | Job |
|---|---|
| `agent/main.py` | **The agent.** `run(claim_id, thread_id)` works one claim. The name is ordinary, and it came with the starting skeleton. |
| `agent/__main__.py` | **The command line.** Picks the claims, calls `run()` for each, prints the results and sets the exit code. |

Keeping them apart means other code and the tests can import `run()` without side effects, and `run()` stays the "one entry point that takes a claim id and a thread id" that `docs/TECH_STACK.md` asks for.

### `main()`: which claims to work

```python
def main(claim_ids: list[str]) -> int:                       # :36
    failed = 0
    for claim_id in claim_ids or waiting_claims():           # :39
        print(f"{claim_id}: ", end="", flush=True)
        claim = run(claim_id, str(uuid4()))                  # :41
        print(report(claim))
        failed += not claim["decision"] or is_unpaid(claim)
    return failed
```

- `claim_ids or waiting_claims()`: `or` returns the first value that's "truthy". An empty list counts as false, so with no claim ids on the command line, it calls `waiting_claims()`.
- `print(..., end="", flush=True)` prints `CLM-1003: ` without starting a new line, and shows it immediately, so you see which claim is in progress while the agent works.
- `str(uuid4())` makes a random, unique id, such as `"3f6c…"`, for this run's thread. See [section 13](#13-the-thread-id).
- `failed += not claim["decision"] or is_unpaid(claim)` adds `True` (which counts as 1) or `False` (0).

### `waiting_claims()`: a list comprehension

```python
return [c["claim_id"] for c in get("/api/claims") if c["status"] == "waiting"]   # :13
```

1. `get("/api/claims")` sends `GET http://localhost:8000/api/claims` and returns the reply as a list of dictionaries, one per claim, in claim id order.
2. `for c in …` takes each claim in turn, calling it `c`.
3. `if c["status"] == "waiting"` keeps only waiting claims.
4. `c["claim_id"]` is what goes into the new list.

The same as a plain loop:

```python
ids = []
for c in get("/api/claims"):
    if c["status"] == "waiting":
        ids.append(c["claim_id"])
return ids
```

Decided claims, claims waiting for sign-off and claims stuck `in_progress` are skipped, so running the command twice doesn't redo finished work.

### `report()` and `is_unpaid()`

`report(claim)` (`:22`) turns the claim the backend returned into the text you see, such as `approve $3,750.00, waiting for sign-off`, followed by the reason and the policy section. `is_unpaid(claim)` (`:16`) is true when the agent approved a claim it was allowed to pay, and didn't pay it. Both read the backend's record, not what the model said, so the report shows what really happened.

## 3. Working one claim: `run()` line by line

```python
54  def run(
55      claim_id: str, thread_id: str, llm: BaseChatModel | None = None
56  ) -> dict[str, Any]:
57      """Run the agent on one claim and return the claim as the agent leaves it."""
58      claim_path = f"/api/claims/{claim_id}"
59      started = post(f"{claim_path}/start", {"thread_id": thread_id})
60      if started.is_error:
61          raise RuntimeError(refusal(started))
62      agent = create_agent(
63          llm or model(),
64          tools=tools_for(started.json()),
65          system_prompt=get("/api/instructions")["text"],
66      )
67      updates = agent.stream(
68          {"messages": [{"role": "user", "content": f"Work claim {claim_id}."}]},
69          config={
70              "configurable": {"thread_id": thread_id},
71              "recursion_limit": MAX_STEPS,
72          },
73          stream_mode="updates",
74      )
75      for update in updates:
76          for node in update.values():
77              for message in node["messages"]:
78                  for step in steps_in(message):
79                      post(f"{claim_path}/steps", step).raise_for_status()
80      return get(claim_path)
```

### Lines 54 to 57: the signature

- `claim_id: str` and `thread_id: str` are **type hints**: both are strings. Python doesn't enforce hints at run time; **pyright** checks them in `npm run check`.
- `llm: BaseChatModel | None = None` is an optional argument. `|` means "or", so it's any LangChain chat model or `None`. The tests pass a stub model here. Normal runs leave it out.
- `-> dict[str, Any]` says it returns a dictionary with string keys.
- The triple-quoted line is a **docstring**, describing what the function does.

### Line 58: building a path

`f"/api/claims/{claim_id}"` is an **f-string**: Python puts the value of `claim_id` in the braces, giving `"/api/claims/CLM-1003"`. This is just text, the address of a route. Nothing is sent yet.

### Line 59: starting the claim

`post(path, body)` is defined in `agent/tools.py:22`:

```python
def post(path: str, body: dict[str, Any]) -> httpx.Response:
    with backend() as client:
        return client.post(path, json=body)
```

- `backend()` (`agent/tools.py:11`) returns `httpx.Client(base_url="http://localhost:8000", timeout=10)`. **httpx** is the library that sends HTTP requests. `base_url` is put in front of every path, so the request goes to `http://localhost:8000/api/claims/CLM-1003/start`.
- `with … as client:` opens the client, and always closes its connection when the block ends, even after an error.
- `json=body` turns the dictionary `{"thread_id": "3f6c…"}` into JSON text for the request body.
- It returns an `httpx.Response`: the status code, the headers and the body.

**How the request travels.** The backend is a server **listening** on port 8000. The agent listens on no port: it's a client. When httpx connects, the operating system gives the agent's end of the connection a temporary port, such as 61163, from a range kept for this (49152 to 65535 on a Mac). The backend sends its reply back to that port, and the port is freed when the connection closes. The backend's log shows these, as in `127.0.0.1:61163 - "POST /api/claims/CLM-1003/start HTTP/1.1" 200 OK`.

On the backend, `start_claim()` in `backend/claims.py` checks the claim is `waiting` (or `in_progress`, to restart a failed run), sets it to `in_progress`, saves the thread id, clears old steps, and returns the whole claim as JSON.

### Lines 60 and 61: a refusal stops the run

- `started.is_error` is an httpx property: true for any 4xx or 5xx status.
- If the claim is already decided, the backend replies 409 with `{"detail": "CLM-1003 is decided, so this can't be done."}`.
- `refusal(started)` (`agent/tools.py:28`) returns `"Refused: " + the detail`.
- `raise RuntimeError(...)` stops `run()` with that message.

### Line 64: `started.json()` and `tools_for`

- `.json()` is an httpx method that reads the body's JSON text and returns the Python value. Here it's a dictionary: the claim the backend just started, with `"status": "in_progress"`. JSON `null` becomes Python `None`.
- `tools_for(...)` makes the six tools for this claim. See [section 4](#4-the-tools-agenttoolspy).
- Using the reply to `start` avoids a second request, and guarantees the tools are built for exactly the claim the backend just started.

### Line 63: `llm or model()`

If a model was passed in, as the tests do, it's used; otherwise `model()` (`agent/main.py:23`) makes one:

```python
def model() -> ChatOpenAI:
    name = os.getenv("MODEL_NAME")
    return ChatOpenAI(
        model=name or DEFAULT_MODEL,                           # "openai/gpt-6-luna"
        base_url=OPENROUTER_BASE_URL,                          # "https://openrouter.ai/api/v1"
        api_key=SecretStr(os.environ["OPENROUTER_API_KEY"]),
        reasoning_effort=None if name else "low",
    )
```

- `ChatOpenAI` comes from `langchain-openai`. It speaks OpenAI's Chat Completions API, which OpenRouter also accepts, so pointing `base_url` at OpenRouter reaches many providers' models.
- `os.getenv("MODEL_NAME")` returns `None` if the variable isn't set. `os.environ["OPENROUTER_API_KEY"]` raises an error if it isn't, because the agent can't work without the key.
- `load_dotenv(override=True)` near the top of `agent/main.py` copies the values in `.env` into the environment when the file is imported.
- `SecretStr` is a Pydantic type that hides the key if it's ever printed or logged.

### Line 65: the system prompt

`get("/api/instructions")` (`agent/tools.py:16`) sends `GET /api/instructions`, raises an error for a 4xx or 5xx reply (`.raise_for_status()`), and returns the JSON as a dictionary. `["text"]` takes the instructions out of it. The backend reads `backend/instructions.md` on every request, so an edit to that file applies to the very next run.

### Line 62: `create_agent(...)`

LangChain's `create_agent` builds the agent but doesn't run it. It returns a compiled LangGraph graph. See [section 6](#6-what-create_agent-builds).

### Lines 67 to 74: `agent.stream(...)`

This prepares a run and returns a **generator**. Nothing runs until the loop on line 75 asks for the first item. See [section 7](#7-what-agentstream-does).

- **Line 68, the input.** The agent's state starts with one message. `"role": "user"` marks it as the request the agent answers. LangChain turns this dictionary into a `HumanMessage`. The message is short because the real guidance is in the system prompt, and the tools already know the claim.
- **Lines 69 to 72, the config.** This is LangChain's standard `RunnableConfig`, a dictionary every LangChain agent, model and chain accepts:
  - `recursion_limit`: the most steps the run may take. Each model call is one step, and each round of tool calls is another. `MAX_STEPS = 50` allows about 25 model calls; a normal claim takes about 7 steps. Past the limit, LangGraph raises `GraphRecursionError`, which stops the run and leaves the claim `in_progress`, so a confused model can't keep running up the bill.
  - `configurable`: a dictionary of settings for this run. `thread_id` is the name LangGraph's memory feature uses. See [section 13](#13-the-thread-id).
  - Other standard keys exist, such as `tags`, `metadata`, `callbacks` and `max_concurrency`. This project doesn't use them.
- **Line 73, `stream_mode="updates"`.** Each item is only what the step just made, labelled by which part of the agent made it:

| Mode | Each item is |
|---|---|
| `"updates"` (used here) | The new messages from one task that just finished, such as `{"model": {"messages": [AIMessage]}}` |
| `"values"` | The whole state, all messages so far, after each step |
| `"messages"` | The model's reply in small pieces, as it's written |

`"updates"` suits saving steps, because each message arrives exactly once.

### Lines 75 to 79: running the agent and saving the steps

Four loops, one inside another, because each item comes in layers:

```python
update = {"model": {"messages": [AIMessage(content="", tool_calls=[...])]}}
```

| Line | Loops over | Example |
|---|---|---|
| 75 `for update in updates` | Each finished task. **Each turn makes the graph run until the next task finishes.** | `{"model": {...}}` or `{"tools": {...}}` |
| 76 `for node in update.values()` | What's inside, skipping the label. `.values()` gives a dictionary's values without its keys. | `{"messages": [...]}` |
| 77 `for message in node["messages"]` | The new messages | One `AIMessage` or one `ToolMessage` |
| 78 `for step in steps_in(message)` | The steps made from one message: one per tool call, or one for text | `{"kind": "tool_call", "name": "get_policy", "content": "{}"}` |
| 79 `post(...).raise_for_status()` | Saves one step | `POST /api/claims/CLM-1003/steps` |

`steps_in()` (`agent/main.py:34`):

```python
def steps_in(message: AnyMessage) -> list[dict[str, str]]:
    if isinstance(message, ToolMessage):
        name = message.name or "tool"
        return [{"kind": "tool_result", "name": name, "content": message.text}]
    steps = []
    if message.text:
        steps.append({"kind": "message", "name": "agent", "content": message.text})
    if isinstance(message, AIMessage):
        steps += [
            {"kind": "tool_call", "name": call["name"], "content": json.dumps(call["args"])}
            for call in message.tool_calls
        ]
    return steps
```

- `isinstance(message, ToolMessage)` checks what kind of message it is.
- `message.text` is the message's text content. It's empty when the model only asked for tools.
- `message.tool_calls` is a list of dictionaries like `{"name": "pay_claim", "args": {"amount": 420.0}, "id": "call_abc"}`.
- `json.dumps(...)` turns the arguments into JSON text for saving.

`.raise_for_status()` turns an error reply into a Python error, which stops the run. Saving a step should never fail, so if it does, it's safer to stop. Tool refusals are handled differently: they go back to the model as text (section 4).

**The graph is paused while each step is saved.** The generator doesn't continue until the loop body finishes, so the agent can't take its next step until the last one is stored. That's why the dashboard shows the steps in order while the agent works. `test_steps_are_recorded_while_the_agent_works` in `agent/tests/test_agent.py` checks this.

### Line 80: the result

When the model replies without asking for tools, the graph ends, the generator runs out, and the loop finishes. `get(claim_path)` fetches the claim from the backend, so `run()` returns the true state, whatever the model said in its last message.

## 4. The tools: `agent/tools.py`

### `tools_for`: a function that makes functions

`tools_for` (`agent/tools.py:33`) is an ordinary function written for this project. The name just means "the tools for this claim". Only `def` is part of Python itself.

```python
def tools_for(claim: dict[str, Any]) -> list[BaseTool]:
    claim_path = f"/api/claims/{claim['claim_id']}"          # :35

    @tool
    def get_claim() -> dict[str, Any]:                       # :38
        """Read the claim: the customer's story, the items and the documents."""
        return get(claim_path)
    ...
    return [get_claim, get_policy, get_claim_history,        # :93 to :100
            get_policy_wording, record_decision, pay_claim]
```

The six tools are defined **inside** `tools_for`. Functions defined inside another function remember the outer function's variables, even after it has returned. This is called a **closure**:

```python
def greeter_for(name):
    def greet():
        return f"Hello, {name}"
    return greet

hello_maya = greeter_for("Maya")
print(hello_maya())       # Hello, Maya
```

Each call to `tools_for` makes six new tools that remember that call's `claim` and `claim_path`. Called for CLM-1003, they fetch and change only CLM-1003.

**Why build tools this way.** The usual pattern defines tools once and gives them arguments, such as `pay_claim(claim_id, amount)`. Then the model chooses the claim, and could choose the wrong one, or be tricked by a claim's text into paying another. Here the tools have no claim id argument at all: the model sees `pay_claim(amount)`, and the claim is fixed by this project's code before the model starts. Most tools take no arguments, so there's nothing for the model to fill in wrong.

### The six tools

| Tool | Request it sends | What goes back to the model |
|---|---|---|
| `get_claim` (`:38`) | `GET /api/claims/CLM-1003` | The claim as a dictionary, which LangChain turns into JSON text |
| `get_policy` (`:43`) | `GET /api/policies/POL-2003` | The policy, with the plan's limits and add-ons |
| `get_claim_history` (`:48`) | `GET /api/customers/CUS-3003/claims` | Earlier claims, with no contact details |
| `get_policy_wording` (`:53`) | `GET /api/policy-wording` | The wording as text: `["text"]` takes it out of the JSON |
| `record_decision` (`:58`) | `POST /api/claims/CLM-1003/decision` | A short sentence saying what happens next |
| `pay_claim` (`:88`) | `POST /api/claims/CLM-1003/payment` | `Paid $420.00.`, or the refusal |

The reading tools use `get()`, which raises an error on a 4xx or 5xx reply. The two changing tools use `post()`, which returns the reply whatever it is, so they can pass a refusal back to the model:

```python
response = post(f"{claim_path}/payment", {"amount": amount})
return refusal(response) if response.is_error else f"Paid ${amount:,.2f}."
```

So when the model tries to pay $3,750 before sign-off, the backend replies 409 and the model reads `Refused: The payout on CLM-1003 needs a handler's sign-off first.` The run carries on, and the model can say a handler must sign off.

`f"${amount:,.2f}"` formats a number as money: `,` adds thousands separators and `.2f` gives two decimal places, so `3750` becomes `$3,750.00`.

### Is returning a list of tools standard?

Passing a **list** to `create_agent(tools=...)` is the standard LangChain way. Its signature (`langchain/agents/factory.py:840`) is:

```python
tools: Sequence[BaseTool | Callable[..., Any] | dict[str, Any]] | None = None
```

| Item in the list | Example | LangChain does |
|---|---|---|
| A `BaseTool` | A function marked `@tool`, as here | Uses it as it is |
| A plain function | `def get_claim(): ...` with no `@tool` | Turns it into a tool itself |
| A `dict` | A tool in a model provider's own format | Passes it to the model unchanged |

A function that **returns** the list, like `tools_for`, is this project's choice, because the tools must be made for each claim. Other sources of tools return the same kind of list: LangChain's `BaseToolkit.get_tools()` (`langchain_core/tools/base.py:1935`) and the MCP adapters' `get_tools()` both return `list[BaseTool]`. So tools from different places can be combined into one list.

`-> list[BaseTool]` is only a type hint for pyright. LangChain never reads it.

## 5. What `@tool` does inside LangChain

A line beginning with `@` just above a function is a **decorator**. Python passes the function to the decorator and keeps what it returns under the same name. So

```python
@tool
def get_claim() -> dict[str, Any]: ...
```

is the same as `get_claim = tool(get_claim)`. After it, `get_claim` is no longer a plain function. It's a LangChain tool object.

### The chain of calls

| Step | Function | File and line |
|---|---|---|
| 1 | `tool(get_claim)` | `langchain_core/tools/convert.py:77` |
| 2 | `_create_tool_factory(get_claim.__name__)(get_claim)`, using the function's own name | `langchain_core/tools/convert.py:375`, `:270` |
| 3 | `_tool_factory(...)` | `langchain_core/tools/convert.py:282` |
| 4 | `StructuredTool.from_function(...)` | `langchain_core/tools/convert.py:317`, defined at `langchain_core/tools/structured.py:188` |

`StructuredTool.from_function` builds the tool from the function:

- **Name** (`structured.py:257`): `name or source_function.__name__`, so `"get_claim"`.
- **Arguments** (`structured.py:260`): `create_schema_from_function(...)` reads the function's parameters and type hints and builds a **Pydantic model** from them. For `pay_claim(amount: float)` that's a model with one field, `amount`, a number. For `record_decision`, the hint `Literal["approve", "decline", "refer"]` becomes "one of these three values".
- **Description** (`structured.py:269` to `:270`): the function's docstring, `source_function.__doc__`, tidied with `textwrap.dedent` (`:293`). `@tool` doesn't parse the docstring by default, so all of it is the description, including the `Args:` section of `record_decision`.
- **The original function** is kept as the tool's `.func`, which is called later (section 9).

The result is a `StructuredTool` (`langchain_core/tools/structured.py:93`), which is a kind of `BaseTool` (`langchain_core/tools/base.py:433`), the parent class of every LangChain tool.

### What the model is shown

Before each model call, LangChain turns each tool into the format the model's API expects (section 8). `ChatOpenAI.bind_tools` (`langchain_openai/chat_models/base.py:2494`) uses `convert_to_openai_tool` from `langchain_core`. For `pay_claim` the model is sent something like:

```json
{
  "type": "function",
  "function": {
    "name": "pay_claim",
    "description": "Pay the claim, once it is approved, its approved payout in US dollars.",
    "parameters": {
      "type": "object",
      "properties": {"amount": {"type": "number"}},
      "required": ["amount"]
    }
  }
}
```

That's why **docstrings and type hints matter in tools**: they're all the model knows about what a tool does and how to call it.

## 6. What `create_agent` builds

`create_agent(model, tools=..., system_prompt=...)` (`langchain/agents/factory.py:840`) returns a compiled **LangGraph graph**: a set of steps, called **nodes**, joined by **edges** that say what runs next.

### The graph for this agent

With no middleware, it has two working nodes:

```
__start__ --> model --(does the last reply ask for tools?)--> yes: tools --> model ...
                                                          '--> no:  __end__
```

You can print the node names: `agent.get_graph().nodes` gives `['__start__', 'model', 'tools', '__end__']`.

| What `create_agent` does | File and line |
|---|---|
| Turns `system_prompt` into a `SystemMessage` | `factory.py:1004` |
| Puts the tools in a `ToolNode` | `factory.py:1088` |
| Keeps the list of tools to show the model | `factory.py:1103` |
| Adds the `model` node, which runs `model_node()` | `factory.py:1543` |
| Adds the `tools` node, the `ToolNode` | `factory.py:1547` |
| Joins `START` to `model` | `factory.py:1675` |
| After `tools`, decides what's next with `tools_to_model()` | `factory.py:1687` |
| After `model`, decides what's next with `model_to_tools()` | `factory.py:1707` |
| Compiles the graph, with no checkpointer | `factory.py:1841` |

### The state: where the history lives

A LangGraph graph keeps a **state** that every node reads and adds to. For an agent it's `AgentState` (`langchain/agents/middleware/types.py:349`), and its main field is:

```python
messages: Required[Annotated[list[AnyMessage], add_messages]]     # types.py:352
```

`Annotated[..., add_messages]` tells LangGraph how to combine new messages with old ones: with the **reducer** function `add_messages` (`langgraph/graph/message.py:61`). It gives each message a unique id if it has none, replaces any message with the same id, and **appends** the rest. So nodes return only their new messages, and the list grows.

### The `ToolNode`

`ToolNode` (`langgraph/prebuilt/tool_node.py:622`) is the `tools` node. When it's created (`__init__`, `:743`), it makes a dictionary from tool name to tool, `tools_by_name` (`:773` to `:784`), so it can find a tool by the name the model gives. If an item isn't already a `BaseTool`, it's converted there (`:781`).

### The edges: deciding what runs next

**After `model`**, `model_to_tools()` (made by `_make_model_to_tools_edge`, `factory.py:1923`) looks at the last `AIMessage`, found by `_fetch_last_ai_and_tool_messages` (`factory.py:1902`):

- No tool calls in it: go to `END`. **This is how the agent loop finishes.**
- Tool calls without results yet: return `[Send("tools", [tool_call]) for tool_call in pending_tool_calls]` (`factory.py:1964`). A `Send` starts **one separate task of the `tools` node for each tool call**, with that one call as its input. This is how several tools run at the same time.

**After `tools`**, `tools_to_model()` (made by `_make_tools_to_model_edge`, `factory.py:2004`) goes back to `model`, so the model can read the results. The exception is a tool marked `return_direct`, which ends the run instead. This project has none.

## 7. What `agent.stream()` does

### A generator

`agent.stream(...)` returns a **generator**, a Python object that produces results one at a time, only when asked. Creating it runs nothing.

```python
def count():
    print("working on 1")
    yield 1
    print("working on 2")
    yield 2

numbers = count()        # prints nothing yet
for n in numbers:        # "working on 1", then the loop body with 1,
    print("got", n)      # then "working on 2", then the loop body with 2
```

`yield` means "hand this value out and pause here until asked for the next one". LangGraph's `stream` is written the same way, so the `for` loop at `agent/main.py:75` is what drives the agent.

`agent.invoke(...)`, which the starting skeleton used, runs the same graph to the end and returns only the final state. Inside, it simply loops over `self.stream(...)` itself (`langgraph/pregel/main.py:3891`). This project uses `stream` so that steps can be saved as they happen.

### Inside `stream`: supersteps

The compiled graph is a LangGraph `Pregel` object, and `stream` is `Pregel.stream` (`langgraph/pregel/main.py:2655`). The core of it:

```python
with SyncPregelLoop(...) as loop:                 # main.py:2899
    ...
    while loop.tick():                            # main.py:2964, plan the next step
        for _ in runner.tick(tasks, ...):         # main.py:2967, run the step's tasks
            yield from _output(stream_mode, ...)  # main.py:2974, hand out what finished
        loop.after_tick()                         # apply the step's changes to the state
```

- LangGraph works in **supersteps**. Each one runs every task that's ready, such as the `model` node, or four `tools` tasks at once.
- `loop.tick()` works out which tasks run in this superstep, and returns `False` when there's nothing left to do.
- `runner.tick(...)` (`langgraph/pregel/_runner.py:176`) runs the tasks. A single task runs straight away in the current thread (`_runner.py:203` to `:207`). With several, it hands each to a pool of worker threads (`_runner.py:259` to `:260`), so they run at the same time.
- `yield from _output(...)` hands out an update **each time a task finishes**. This is where the generator pauses, and where your loop body runs.
- **Changes to the state are applied between supersteps**, in `loop.after_tick()`. That's when `add_messages` adds the new messages to the history.

### The recursion limit

`loop.tick()` counts supersteps. When the count passes `recursion_limit`, the loop stops with the status `"out_of_steps"`, and `stream` raises `GraphRecursionError` (`langgraph/pregel/main.py:3011`) with the message "Recursion limit of 50 reached without hitting a stop condition".

## 8. Inside one model call

Each time the `model` node runs:

| # | What happens | Function | File and line |
|---|---|---|---|
| 1 | Bundles the current state into a request: the messages so far, the tools, the system message | `model_node()` builds a `ModelRequest(messages=state["messages"], ...)` | `langchain/agents/factory.py:1468` |
| 2 | Runs the model | `_execute_model_sync(request)` | `factory.py:1441` |
| 3 | Attaches the tools' descriptions to the model | `_get_bound_model(request)` calls `request.model.bind_tools(final_tools, ...)` | `factory.py:1298`, `:1434` |
| 4 | **Puts the system prompt in front of the whole history** | `messages = [request.system_message, *messages]` | `factory.py:1452` |
| 5 | **Calls the model with all of it** | `output = model_.invoke(messages)` | `factory.py:1454` |
| 6 | LangChain's standard path for a chat model call | `BaseChatModel.invoke` → `generate_prompt` → `generate` → `_generate_with_cache` | `langchain_core/language_models/chat_models.py:475`, `:1869`, `:1592`, `:1892` |
| 7 | ChatOpenAI's own call | `ChatOpenAI._generate` | `langchain_openai/chat_models/base.py:1927` |
| 8 | Turns the messages into the API's format: `system`, `user`, `assistant` (with its tool calls) and `tool` (with the id of the call it answers) | `_get_request_payload` and `_convert_message_to_dict` | `base.py:2018`, `:472` |
| 9 | **Sends the HTTPS request to OpenRouter**, through the official `openai` Python package | `self.client.with_raw_response.create(**payload)`, where `self.client` is `openai.OpenAI(...).chat.completions` | `base.py:1979`, client made at `:1522` to `:1523` |
| 10 | Turns the reply into an `AIMessage`, with any tool calls in `.tool_calls` | `_create_chat_result` and `_convert_dict_to_message` | `base.py:2049`, `:2109`, `:218` |
| 11 | Returns the new message as an update to the state | `_build_commands`, which returns `Command(update={"messages": [AIMessage]})` | `factory.py:213` |

Step 9 is `POST https://openrouter.ai/api/v1/chat/completions`, carrying roughly: the model name, `reasoning_effort: "low"`, the `messages` and the `tools`.

In this project's setup the model's reply comes back whole, through `_generate`. With `stream_mode="messages"`, LangChain would use `_stream` instead, to hand out the reply in pieces.

The model itself keeps nothing between calls. **Steps 4 and 5 are how it "remembers": every call sends the system prompt and the whole conversation again.**

## 9. Inside one tool call

When the model's reply asks for tools, the next superstep runs them:

| # | What happens | Function | File and line |
|---|---|---|---|
| 1 | One `tools` task per tool call | `model_to_tools()` returns `[Send("tools", [tool_call]), ...]` | `langchain/agents/factory.py:1964` |
| 2 | The tasks run at the same time, in worker threads | `PregelRunner.tick` | `langgraph/pregel/_runner.py:259` |
| 3 | The `ToolNode` gets its one tool call | `ToolNode._func(input, config, runtime)` | `langgraph/prebuilt/tool_node.py:793` |
| 4 | Reads the tool call out of its input | `self._parse_input(input)` | `tool_node.py:1224` |
| 5 | Runs the call. It's a list of one here, so one worker thread. | `executor.map(self._run_one, tool_calls, ...)`, with an executor from `get_executor_for_config` | `tool_node.py:821` to `:823`; `langchain_core/runnables/config.py:660` |
| 6 | **Finds the tool by the name the model gave** | `_run_one`: `tool = self.tools_by_name.get(call["name"])` | `tool_node.py:1014`, `:1032` |
| 7 | Runs it, catching errors | `self._execute_tool_sync(...)` | `tool_node.py:1046`, defined at `:922` |
| 8 | Invokes the tool with the model's arguments | `response = tool.invoke(call_args, config)` | `tool_node.py:958` |
| 9 | LangChain's standard tool path | `BaseTool.invoke` → `self.run(...)` | `langchain_core/tools/base.py:757`, `:764` |
| 10 | Reports the start to any callbacks, such as tracing tools | `callback_manager.on_tool_start(...)` | `base.py:1073` |
| 11 | **Checks the model's arguments against the tool's Pydantic model** | `self._to_args_and_kwargs(...)` | `base.py:1091`, defined at `:970` |
| 12 | Calls the tool's `_run` | `context.run(self._run, *tool_args, **tool_kwargs)` | `base.py:1098` |
| 13 | **Calls this project's function** | `StructuredTool._run` → `return self.func(*args, **kwargs)` | `langchain_core/tools/structured.py:129`, `:152` |
| 14 | This project's tool runs, and calls the backend | for example `get_claim()` → `get(claim_path)` | `agent/tools.py:38` to `:40` |
| 15 | Wraps the return value in a `ToolMessage`, with the id of the call it answers | `_format_output(content, artifact, tool_call_id, self.name, status)` | `base.py:1133`, `:1390` |
| 16 | A dictionary or list return value becomes JSON text | `_stringify` → `json.dumps(content, ensure_ascii=False)` | `langchain_core/tools/base.py` |
| 17 | Returns the `ToolMessage` as an update to the state | `_normalize_tool_response` and `_combine_tool_outputs` | `tool_node.py`, around `:962` and `:862` |

### What a tool returns becomes text

`get_claim()` returns a dictionary. Step 16 turns it into JSON text, because a `ToolMessage` holds text for the model to read. `get_policy_wording()` already returns text, so that's kept as it is.

### The tool call id

Each tool call from the model has an id, such as `"call_abc123"`. The `ToolMessage` carries the same id as `tool_call_id`. That's how the model, and `model_to_tools()`, match each result to its call, even when the results finish in a different order.

### When a tool call goes wrong

There are two kinds of failure, handled differently:

| Failure | Example | What happens |
|---|---|---|
| The **backend refuses** a change | Paying before sign-off | The tool returns `Refused: ...` as normal text. For LangChain it's a successful call. |
| The **model's arguments don't fit** the tool | `outcome="maybe"`, not one of the three values | Step 11 raises a Pydantic `ValidationError`. `_execute_tool_sync` turns it into a `ToolInvocationError` (`tool_node.py:964`) and returns a `ToolMessage` with `status="error"` and a description of the problem (`tool_node.py:1007`, using `_default_handle_tool_errors` at `:383`). The model reads the error and can try again. |

Other errors inside a tool, such as the backend being down so `get()` raises an error, are passed to the same handler. By default it turns only `ToolInvocationError` into a message, and lets other errors stop the run.

### Why the tools run in separate threads

The demonstration in section 12 prints the thread each tool runs in:

```
[ThreadPoolExecutor-2_0] GET /api/claims/CLM-1001
[ThreadPoolExecutor-3_0] GET /api/policies/POL-2001
[ThreadPoolExecutor-4_0] GET /api/customers/CUS-3001/claims
[ThreadPoolExecutor-5_0] GET /api/policy-wording
```

Each of the four `Send` tasks makes its own small thread pool in step 5, so each tool runs in a different one. They run at the same time, so the four reads take about as long as the slowest, not the four added together.

## 10. How the conversation history grows

Every model call gets the system prompt plus every message so far. Here's what a stub model received in this project, with one reading round, then a decision, then a final reply:

```
MODEL CALL 1: sent 2 messages: System, Human
MODEL CALL 2: sent 5 messages: System, Human, AI, Tool(get_claim), Tool(get_policy)
MODEL CALL 3: sent 7 messages: System, Human, AI, Tool(get_claim), Tool(get_policy), AI, Tool(record_decision)
```

| Message type | LangChain class | Where it comes from | Sent to the API as |
|---|---|---|---|
| System | `SystemMessage` | `system_prompt`, the text of `backend/instructions.md` | `"role": "system"` |
| Human | `HumanMessage` | `{"role": "user", "content": "Work claim CLM-1003."}` | `"role": "user"` |
| AI | `AIMessage` | Each model reply, with any `.tool_calls` | `"role": "assistant"` |
| Tool | `ToolMessage` | Each tool's result, with `tool_call_id` | `"role": "tool"` |

The steps:

1. The state starts as `[HumanMessage]`. The system prompt isn't stored in the state; `_execute_model_sync` puts it in front on every call (section 8, step 4).
2. The `model` node returns `{"messages": [AIMessage]}`. Between supersteps, `add_messages` appends it.
3. Each `tools` task returns `{"messages": [ToolMessage]}`, and `add_messages` appends each one.
4. The next model call reads the longer list.

Two consequences:

- **Cost grows with each call.** Each call resends everything before it, including the full policy wording, about 7,700 characters. A claim with three model calls sends the wording three times.
- **Nothing is kept after the run.** The state lives only while the graph runs. With no checkpointer, it's gone when `run()` returns (section 13).

## 11. How the run ends

1. The model replies with text and no tool calls, such as "Approved $3,750 under section 7; a handler must sign off before payment."
2. `model_to_tools()` sees `len(last_ai_message.tool_calls) == 0` and returns `END` (section 6).
3. `loop.tick()` finds nothing left to run and returns `False`. `Pregel.stream` hands out any last output and returns, so the generator is used up.
4. The `for update in updates:` loop at `agent/main.py:75` ends.
5. `run()` fetches the claim from the backend and returns it (line 80).
6. `main()` prints `report(claim)`, counts any failure, and moves to the next claim.

Other ways a run can end:

| Cause | What happens | The claim is left |
|---|---|---|
| The recursion limit | `GraphRecursionError` stops the run and the program | `in_progress`. Rerun it by id. |
| The OpenRouter key is wrong or the service is down | The `openai` package raises an error from `model_.invoke`, after its own retries | `in_progress` |
| The backend stops | httpx raises a connection error | Wherever it got to |
| The model never records a decision | `run()` returns normally, and `report()` prints `FAILED: the agent finished without a decision` | `in_progress` |
| The model approves and doesn't pay | `report()` prints `FAILED: approved ... but not paid` | `decided`, unpaid |

## 12. A real run, update by update

This is what `agent.stream(..., stream_mode="updates")` handed out in a demonstration with a stub model, asking for the four reading tools and then finishing:

```
graph nodes: ['__start__', 'model', 'tools', '__end__']
update 1: {'model': {'messages': [AIMessage]}}
update 2: {'tools': {'messages': [ToolMessage(get_claim)]}}           '{"claim_id": "CLM-1001", ...'
update 3: {'tools': {'messages': [ToolMessage(get_policy_wording)]}}  '# UnderCover Travel Insurance: ...'
update 4: {'tools': {'messages': [ToolMessage(get_policy)]}}          '{"policy_id": "POL-2001", ...'
update 5: {'tools': {'messages': [ToolMessage(get_claim_history)]}}   '[{"claim_id": "CLM-0412", ...'
update 6: {'model': {'messages': [AIMessage]}}
```

Points to notice:

- **Each tool is a separate update**, because each runs as its own task (section 6).
- **The results arrive in the order the tools finish**, not the order the model asked for them. Here the policy wording, read from a file, beat the policy. The dashboard pairs each call with its result by tool name, in `dashboard/src/StepsPanel.tsx`, so the order doesn't matter there.
- **Every tool result is text.** Dictionaries were turned into JSON (section 9, step 16).

A full real run on one claim usually looks like this:

| Superstep | Node | Update | Saved steps |
|---|---|---|---|
| 1 | `model` | An `AIMessage` asking for the four reading tools | 4 `tool_call` |
| 2 | `tools` ×4, at once | Four `ToolMessage`s, as each finishes | 4 `tool_result` |
| 3 | `model` | An `AIMessage` calling `record_decision` | 1 `tool_call` |
| 4 | `tools` | `Recorded. The claim is not paid yet: now pay $420.00.` | 1 `tool_result` |
| 5 | `model` | An `AIMessage` calling `pay_claim` | 1 `tool_call` |
| 6 | `tools` | `Paid $420.00.` | 1 `tool_result` |
| 7 | `model` | An `AIMessage` with a summary and no tool calls, then `END` | 1 `message` |

That's 7 supersteps of the 50 allowed, and 13 steps on the dashboard.

## 13. The thread id

**What it's for in LangGraph.** A **checkpointer** saves the graph's state after every superstep, filed under `config["configurable"]["thread_id"]`. Run the graph again with the same thread id, and it continues from the saved state: the conversation is remembered, and a run that crashed can resume.

**What it does in this project now: nothing.** `create_agent` is called without a `checkpointer`, so the graph is compiled with none (`factory.py:1841`), and LangGraph ignores the thread id. Every run starts with an empty conversation.

| Where the thread id goes | Used? |
|---|---|
| Made in `agent/__main__.py:41` with `uuid4()` | |
| Sent to `start_claim`, and saved in the `claims` table's `thread_id` column | Stored, never read back |
| Passed in `config["configurable"]` | Ignored, as there's no checkpointer |
| Sent to the model | No: the model only receives messages |

It's passed because `docs/TECH_STACK.md` asks for an entry point "that takes a claim id and a thread id", so the run and the claim carry the same label from the start. The course plan in `AGENTS.md` adds durable state in a later build, which is when a checkpointer would put it to work.

## 14. Reference: every function in the chain

### This project

| Function | File and line | Does |
|---|---|---|
| `main` | `agent/__main__.py:36` | Picks claims, runs each, prints, counts failures |
| `waiting_claims` | `agent/__main__.py:11` | The waiting claims' ids, in queue order |
| `is_unpaid` | `agent/__main__.py:16` | Approved within the limit, and not paid |
| `report` | `agent/__main__.py:22` | The printed result for one claim |
| `model` | `agent/main.py:23` | The `ChatOpenAI` client for OpenRouter |
| `steps_in` | `agent/main.py:34` | Turns one message into steps |
| `run` | `agent/main.py:54` | Works one claim |
| `backend` | `agent/tools.py:11` | An httpx client for `http://localhost:8000` |
| `get` | `agent/tools.py:16` | `GET`, raising an error on a 4xx or 5xx reply |
| `post` | `agent/tools.py:22` | `POST`, returning the reply whatever it is |
| `refusal` | `agent/tools.py:28` | `"Refused: "` plus the backend's reason |
| `tools_for` | `agent/tools.py:33` | The six tools, tied to one claim |

### LangChain and LangGraph

| Function or class | File and line | Does |
|---|---|---|
| `tool` | `langchain_core/tools/convert.py:77` | The `@tool` decorator |
| `StructuredTool.from_function` | `langchain_core/tools/structured.py:188` | Builds a tool from a function: name, arguments, description |
| `StructuredTool` | `langchain_core/tools/structured.py:93` | The kind of tool `@tool` makes |
| `BaseTool` | `langchain_core/tools/base.py:433` | The parent class of every tool |
| `create_agent` | `langchain/agents/factory.py:840` | Builds the agent's graph |
| `AgentState.messages` | `langchain/agents/middleware/types.py:352` | The conversation, combined with `add_messages` |
| `add_messages` | `langgraph/graph/message.py:61` | Appends new messages to the history |
| `model_node` | `langchain/agents/factory.py:1468` | The `model` node |
| `_execute_model_sync` | `langchain/agents/factory.py:1441` | Adds the system prompt and calls the model |
| `_get_bound_model` | `langchain/agents/factory.py:1298` | Attaches the tools to the model |
| `_make_model_to_tools_edge` | `langchain/agents/factory.py:1923` | After the model: `END`, or one `Send` per tool call |
| `_make_tools_to_model_edge` | `langchain/agents/factory.py:2004` | After the tools: back to the model |
| `_fetch_last_ai_and_tool_messages` | `langchain/agents/factory.py:1902` | Finds the last model reply and the results after it |
| `Pregel.stream` | `langgraph/pregel/main.py:2655` | Runs the graph superstep by superstep, as a generator |
| `Pregel.invoke` | `langgraph/pregel/main.py:3836` | The same, to the end, via `stream` |
| `PregelRunner.tick` | `langgraph/pregel/_runner.py:176` | Runs one superstep's tasks, in threads when there are several |
| `GraphRecursionError` | raised at `langgraph/pregel/main.py:3011` | The recursion limit was reached |
| `BaseChatModel.invoke` | `langchain_core/language_models/chat_models.py:475` | Any chat model's call |
| `ChatOpenAI.bind_tools` | `langchain_openai/chat_models/base.py:2494` | Turns tools into the API's format |
| `ChatOpenAI._generate` | `langchain_openai/chat_models/base.py:1927` | Sends the request to OpenRouter |
| `ChatOpenAI._get_request_payload` | `langchain_openai/chat_models/base.py:2018` | Builds the request body |
| `ToolNode` | `langgraph/prebuilt/tool_node.py:622` | The `tools` node |
| `ToolNode._func` | `langgraph/prebuilt/tool_node.py:793` | Runs the node's tool calls |
| `ToolNode._run_one` | `langgraph/prebuilt/tool_node.py:1014` | Finds one tool by name |
| `ToolNode._execute_tool_sync` | `langgraph/prebuilt/tool_node.py:922` | Invokes it, turning errors into messages |
| `BaseTool.run` | `langchain_core/tools/base.py:1009` | Checks the arguments and calls `_run` |
| `StructuredTool._run` | `langchain_core/tools/structured.py:129` | Calls this project's function: `self.func(...)` at `:152` |
| `_format_output` | `langchain_core/tools/base.py:1390` | Wraps the result in a `ToolMessage` |

## 15. Exploring it yourself

### With the debugger, free

1. In VS Code or Cursor, set a breakpoint in `agent/tools.py` on `return get(claim_path)` inside `get_claim`, by clicking left of the line number.
2. Open the Testing panel and debug `test_approve_and_pay` in `agent/tests/test_agent.py`. It uses a stub model, so it costs nothing.
3. When it stops, open **Call Stack**. It shows the chain in section 9, from `run()` through LangGraph and `langchain_core` to `get_claim`. Click any line to open the file there.
4. Set a breakpoint at `langchain/agents/factory.py:1454`, `output = model_.invoke(messages)`, and look at `messages` in the **Variables** panel to see the whole history being sent.

### With a short script, free

This prints every update, as in section 12. Save it anywhere outside the project's folders, and run it from the project root with `uv run python <path to the file>`. It uses a temporary database, so your real one isn't touched:

```python
import os, tempfile
os.environ["UNDERCOVER_DB"] = os.path.join(tempfile.mkdtemp(), "demo.db")

from fastapi.testclient import TestClient
from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from agent import tools
from backend.main import app


class Stub(GenericFakeChatModel):
    def bind_tools(self, tools, **kwargs):
        return self


tools.backend = lambda: TestClient(app)      # no server needed
with TestClient(app):
    claim = tools.post("/api/claims/CLM-1001/start", {"thread_id": "demo"}).json()
    replies = iter([
        AIMessage(content="", tool_calls=[
            {"name": "get_claim", "args": {}, "id": "1"},
            {"name": "get_policy", "args": {}, "id": "2"},
        ]),
        AIMessage(content="Done."),
    ])
    agent = create_agent(Stub(messages=replies), tools=tools.tools_for(claim), system_prompt="Decide.")
    for update in agent.stream({"messages": [{"role": "user", "content": "Work claim CLM-1001."}]},
                               stream_mode="updates"):
        print(update)
```

On Windows PowerShell, set `$env:PYTHONPATH = "."` first, so Python can find the project's packages. On a Mac, run `PYTHONPATH=. uv run python <file>`.

### With the real model

Start `npm run dev`, open a claim in the dashboard, and run `uv run -m agent <claim id>` in a second terminal. The steps appear in **What the agent did** as the agent works.
