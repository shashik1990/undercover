import re

import pytest
from fastapi.testclient import TestClient

from backend.database import database, reset
from backend.main import app


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_list_claims(client):
    claims = client.get("/api/claims").json()
    assert [c["claim_id"] for c in claims] == [f"CLM-{n}" for n in range(1001, 1026)]
    assert {c["status"] for c in claims} == {"waiting"}
    assert claims[0]["customer_name"] == "Maya Patel"


def test_get_claim(client):
    claim = client.get("/api/claims/CLM-1001").json()
    assert claim["story"].startswith("My flight home from Rome")
    assert claim["status"] == "waiting"
    assert len(claim["items"]) == 3
    assert len(claim["documents"]) == 4


def test_get_policy(client):
    policy = client.get("/api/policies/POL-2001").json()
    assert policy["plan"]["name"] == "UnderCover Premium"
    assert policy["plan"]["per_item_limit"] == 300
    assert policy["add_ons"] == []


def test_policy_add_ons(client):
    policies = [client.get(f"/api/policies/POL-{n}").json() for n in range(2001, 2026)]
    add_ons = {a["add_on"]: a for policy in policies for a in policy["add_ons"]}
    assert add_ons["electronics_plus"]["electronics_per_item_limit"] == 1200


def test_customer_and_history(client):
    customer = client.get("/api/customers/CUS-3001").json()
    assert customer["email"] == "maya.patel@example.com"
    history = client.get("/api/customers/CUS-3001/claims")
    assert [c["claim_id"] for c in history.json()] == ["CLM-0412"]
    for detail in ("Maya", "email", "phone", "address", "date_of_birth"):
        assert detail not in history.text


def test_reference_records(client):
    assert len(client.get("/api/handlers").json()) == 3
    wording = client.get("/api/policy-wording").json()["text"]
    assert wording.startswith("# UnderCover Travel Insurance: Policy Wording")
    assert "UnderCover Agent" in client.get("/api/instructions").json()["text"]


@pytest.mark.parametrize(
    "path",
    [
        "claims/CLM-9999",
        "policies/POL-9999",
        "customers/CUS-9999",
        "customers/CUS-9999/claims",
    ],
)
def test_unknown_id(client, path):
    assert client.get(f"/api/{path}").status_code == 404


def test_restart_keeps_the_data_and_reset_restores_it(client):
    with database() as db:
        db.execute("UPDATE claims SET status = 'decided' WHERE claim_id = 'CLM-1001'")
    with TestClient(app) as restarted:
        assert restarted.get("/api/claims/CLM-1001").json()["status"] == "decided"
    reset()
    claims = client.get("/api/claims").json()
    assert len(claims) == 25
    assert {c["status"] for c in claims} == {"waiting"}


def test_every_operation_follows_the_api_rules():
    schema = app.openapi()
    operations = [o for path in schema["paths"].values() for o in path.values()]
    for operation in operations:
        assert re.fullmatch(r"[a-z]+(_[a-z]+)*", operation["operationId"])
        assert "_api_" not in operation["operationId"]
        assert "\n" not in operation["description"]
        assert all(p["required"] for p in operation.get("parameters", []))
        if "requestBody" in operation:
            assert operation["requestBody"]["required"]
            content = operation["requestBody"]["content"]["application/json"]
            body = schema["components"]["schemas"][
                content["schema"]["$ref"].split("/")[-1]
            ]
            assert set(body["required"]) == set(body["properties"])
