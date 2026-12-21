import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

from agent import __main__ as cli
from agent import main, tools
from backend.main import app

REASON = "The delay is covered. The receipts support the costs."


class StubModel(GenericFakeChatModel):
    """A chat model that gives scripted replies in place of a real model."""

    def bind_tools(self, tools, **kwargs):
        return self


@pytest.fixture(autouse=True)
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("UNDERCOVER_DB", str(tmp_path / "test.db"))
    monkeypatch.setattr(tools, "backend", lambda: TestClient(app))
    with TestClient(app) as client:
        yield client


def call(name, **args):
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": name}])


def decide(outcome, payout):
    return call(
        "record_decision",
        outcome=outcome,
        payout=payout,
        reason=REASON,
        policy_section="3. Trip Delay",
    )


def work(*replies, claim_id="CLM-1001"):
    return main.run(claim_id, "thread-1", StubModel(messages=iter(replies)))


def test_approve_and_pay():
    claim = work(
        call("get_claim"),
        call("get_policy"),
        call("get_claim_history"),
        call("get_policy_wording"),
        decide("approve", 420),
        call("pay_claim", amount=420),
        AIMessage(content="Approved and paid."),
    )
    assert claim["status"] == "decided"
    assert claim["decision"]["reason"] == REASON
    assert claim["payment"]["amount"] == 420
    assert cli.report(claim).startswith("approve $420.00, paid")


@pytest.mark.parametrize("outcome", ["decline", "refer"])
def test_decline_and_refer(outcome):
    claim = work(decide(outcome, 0), AIMessage(content="Done."))
    assert claim["status"] == "decided"
    assert claim["payment"] is None
    assert cli.report(claim).startswith(f"{outcome}\n")


def test_payment_over_the_limit_is_blocked(client):
    claim = work(
        decide("approve", 1500),
        call("pay_claim", amount=1500),
        AIMessage(content="A handler needs to sign this off."),
    )
    assert claim["status"] == "awaiting_signoff"
    assert claim["payment"] is None
    assert "waiting for sign-off" in cli.report(claim)
    steps = client.get("/api/claims/CLM-1001/steps").json()
    refused = next(
        s for s in steps if s["kind"] == "tool_result" and s["name"] == "pay_claim"
    )
    assert refused["content"].startswith("Refused: The payout on CLM-1001 needs")
    assert steps[-1]["content"] == "A handler needs to sign this off."


def test_refused_decision_can_be_corrected():
    claim = work(
        decide("decline", 100), decide("decline", 0), AIMessage(content="Declined.")
    )
    assert claim["decision"]["payout"] == 0


def test_steps_are_recorded_while_the_agent_works(client):
    seen = []

    def replies():
        for reply in (call("get_claim"), decide("decline", 0), AIMessage("Declined.")):
            seen.append(len(client.get("/api/claims/CLM-1001/steps").json()))
            yield reply

    main.run("CLM-1001", "thread-1", StubModel(messages=replies()))
    assert seen == [0, 2, 4]
    steps = client.get("/api/claims/CLM-1001/steps").json()
    assert [(s["kind"], s["name"]) for s in steps] == [
        ("tool_call", "get_claim"),
        ("tool_result", "get_claim"),
        ("tool_call", "record_decision"),
        ("tool_result", "record_decision"),
        ("message", "agent"),
    ]


def test_the_agent_has_six_tools():
    claim = {"claim_id": "CLM-1001", "policy_id": "POL-2001", "customer_id": "CUS-3001"}
    assert [t.name for t in tools.tools_for(claim)] == [
        "get_claim",
        "get_policy",
        "get_claim_history",
        "get_policy_wording",
        "record_decision",
        "pay_claim",
    ]


def test_a_decided_claim_is_refused():
    work(decide("decline", 0), AIMessage(content="Declined."))
    with pytest.raises(RuntimeError, match="CLM-1001 is decided"):
        work(AIMessage(content="Again."))


def test_command_line_works_the_waiting_claims(client, monkeypatch, capsys):
    work(decide("decline", 0), AIMessage(content="Declined."))
    worked = []

    def stub_run(claim_id, thread_id):
        worked.append(claim_id)
        return client.get(f"/api/claims/{claim_id}").json()

    monkeypatch.setattr(cli, "run", stub_run)
    assert cli.main([]) == 24
    assert worked == [f"CLM-{n}" for n in range(1002, 1026)]
    assert "CLM-1002: FAILED" in capsys.readouterr().out


@pytest.mark.parametrize("replies", [[], [decide("approve", 420)]])
def test_a_run_without_a_decision_or_payment_is_a_failure(monkeypatch, capsys, replies):
    monkeypatch.setattr(
        cli,
        "run",
        lambda claim_id, thread_id: work(*replies, AIMessage(content="Hello.")),
    )
    assert cli.main(["CLM-1001"]) == 1
    assert "FAILED" in capsys.readouterr().out


def test_model_name(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.delenv("MODEL_NAME", raising=False)
    assert main.model().model_name == "openai/gpt-6-luna"
    monkeypatch.setenv("MODEL_NAME", "openrouter/free")
    assert main.model().model_name == "openrouter/free"
