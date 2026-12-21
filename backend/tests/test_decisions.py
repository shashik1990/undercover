import pytest

from backend import claims

CLAIM = "/api/claims/CLM-1001"


def start(client):
    return client.post(f"{CLAIM}/start", json={"thread_id": "thread-1"})


def decide(client, outcome="approve", payout=100.0):
    decision = {
        "outcome": outcome,
        "payout": payout,
        "reason": "The delay is covered. The receipts support it.",
        "policy_section": "3. Trip Delay",
    }
    return client.post(f"{CLAIM}/decision", json=decision)


def pay(client, amount):
    return client.post(f"{CLAIM}/payment", json={"amount": amount})


def sign_off(client, handler_id="HND-01"):
    return client.post(f"{CLAIM}/signoff", json={"handler_id": handler_id})


def add_step(client, content):
    step = {"kind": "message", "name": "agent", "content": content}
    return client.post(f"{CLAIM}/steps", json=step)


def reach(client, status):
    """Take the claim to a status."""
    if status != "waiting":
        start(client)
    if status == "awaiting_signoff":
        decide(client, payout=1500)
    if status == "decided":
        decide(client, payout=100)
    assert client.get(CLAIM).json()["status"] == status


def test_approve_and_pay(client):
    assert start(client).json()["status"] == "in_progress"
    claim = decide(client, payout=420).json()
    assert claim["status"] == "decided"
    assert claim["decision"]["policy_section"] == "3. Trip Delay"
    assert claim["payment"] is None
    assert pay(client, 420).json()["payment"]["amount"] == 420
    summary = client.get("/api/claims").json()[0]
    assert (summary["outcome"], summary["payout"]) == ("approve", 420)


@pytest.mark.parametrize("outcome", ["decline", "refer"])
def test_decline_and_refer(client, outcome):
    start(client)
    claim = decide(client, outcome, 0).json()
    assert claim["status"] == "decided"
    assert claim["decision"]["outcome"] == outcome
    assert pay(client, 100).status_code == 409


@pytest.mark.parametrize(
    ("payout", "status"), [(1000.00, "decided"), (1000.01, "awaiting_signoff")]
)
def test_approval_limit(client, payout, status):
    start(client)
    assert decide(client, payout=payout).json()["status"] == status


def test_payment_waits_for_sign_off(client):
    reach(client, "awaiting_signoff")
    for amount in (1500, 1000):
        refused = pay(client, amount)
        assert refused.status_code == 409
        assert "sign-off" in refused.json()["detail"]
    assert client.get(CLAIM).json()["payment"] is None

    claim = sign_off(client).json()
    assert claim["status"] == "decided"
    assert claim["signoff"]["handler_name"] == "Dana Whitfield"
    assert claim["signoff"]["signed_off_at"]
    assert claim["payment"]["amount"] == 1500
    assert pay(client, 1500).status_code == 409


def test_payment_refusals(client):
    start(client)
    assert "not approved" in pay(client, 100).json()["detail"]
    decide(client, payout=100)
    assert "$100.00" in pay(client, 99.99).json()["detail"]
    assert client.get(CLAIM).json()["payment"] is None
    assert pay(client, 100).status_code == 200
    second = pay(client, 100)
    assert second.status_code == 409
    assert "already paid" in second.json()["detail"]


@pytest.mark.parametrize(
    ("status", "refused"),
    [
        ("waiting", [decide, sign_off, lambda client: add_step(client, "Hello")]),
        ("in_progress", [sign_off]),
        ("awaiting_signoff", [start, decide]),
        ("decided", [start, decide, sign_off]),
    ],
)
def test_changes_a_status_does_not_allow(client, status, refused):
    reach(client, status)
    for change in refused:
        assert change(client).status_code == 409
    assert client.get(CLAIM).json()["status"] == status


@pytest.mark.parametrize(
    ("outcome", "payout"),
    [("approve", 0), ("approve", -5), ("decline", 10), ("refer", 10)],
)
def test_payout_must_match_the_outcome(client, outcome, payout):
    start(client)
    assert decide(client, outcome, payout).status_code == 422
    assert client.get(CLAIM).json()["decision"] is None


def test_who_can_sign_off(client, monkeypatch):
    reach(client, "awaiting_signoff")
    assert sign_off(client, "HND-99").status_code == 404
    trainee = {
        "handler_id": "HND-04",
        "name": "Trainee",
        "can_approve_over_limit": False,
    }
    monkeypatch.setattr(claims, "read_data", lambda name: [trainee])
    assert sign_off(client, "HND-04").status_code == 403


def test_steps_and_restart(client):
    start(client)
    add_step(client, "First")
    add_step(client, "Second")
    steps = client.get(f"{CLAIM}/steps").json()
    assert [s["content"] for s in steps] == ["First", "Second"]
    start(client)
    assert client.get(f"{CLAIM}/steps").json() == []
