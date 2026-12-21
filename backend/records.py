"""The policies, the customers and UnderCover's reference records."""

import json
from typing import Any

from fastapi import APIRouter, HTTPException

from backend.database import BACKEND, DATA, database, read_data
from backend.models import Customer, Handler, Policy, PreviousClaim, Text

router = APIRouter(prefix="/api")


def find_customer(customer_id: str) -> dict[str, Any]:
    """Return a customer's record, or a 404 if there is no such customer."""
    with database() as db:
        row = db.execute(
            "SELECT data FROM customers WHERE customer_id = ?", [customer_id]
        ).fetchone()
    if not row:
        raise HTTPException(404, f"There is no customer {customer_id}.")
    return json.loads(row["data"])


@router.get("/policies/{policy_id}", operation_id="get_policy")
def get_policy(policy_id: str) -> Policy:
    """Get a policy with its plan's limits and its add-ons."""
    with database() as db:
        row = db.execute(
            "SELECT data FROM policies WHERE policy_id = ?", [policy_id]
        ).fetchone()
    if not row:
        raise HTTPException(404, f"There is no policy {policy_id}.")
    policy = json.loads(row["data"])
    reference = read_data("plans.json")
    policy["plan"] = next(p for p in reference["plans"] if p["plan"] == policy["plan"])
    policy["add_ons"] = [
        a for a in reference["add_ons"] if a["add_on"] in policy["add_ons"]
    ]
    return Policy(**policy, deductible_applies_to=reference["deductible_applies_to"])


@router.get("/customers/{customer_id}", operation_id="get_customer")
def get_customer(customer_id: str) -> Customer:
    """Get a customer's contact details."""
    return Customer(**find_customer(customer_id))


@router.get("/customers/{customer_id}/claims", operation_id="get_claim_history")
def get_claim_history(customer_id: str) -> list[PreviousClaim]:
    """List a customer's earlier claims, without contact details."""
    return find_customer(customer_id)["previous_claims"]


@router.get("/handlers", operation_id="list_handlers")
def list_handlers() -> list[Handler]:
    """List the claims handlers."""
    return read_data("handlers.json")


@router.get("/policy-wording", operation_id="get_policy_wording")
def get_policy_wording() -> Text:
    """Get the policy wording."""
    return Text(text=(DATA / "policy_wording.md").read_text(encoding="utf-8"))


@router.get("/instructions", operation_id="get_instructions")
def get_instructions() -> Text:
    """Get the agent's instructions."""
    return Text(text=(BACKEND / "instructions.md").read_text(encoding="utf-8"))
