"""The agent's tools, which reach UnderCover's records through the backend's API."""

from typing import Any, Literal

import httpx
from langchain_core.tools import BaseTool, tool

BACKEND_URL = "http://localhost:8000"


def backend() -> httpx.Client:
    """Return a client for the UnderCover backend."""
    return httpx.Client(base_url=BACKEND_URL, timeout=10)


def get(path: str) -> Any:
    """Read from the backend."""
    with backend() as client:
        return client.get(path).raise_for_status().json()


def post(path: str, body: dict[str, Any]) -> httpx.Response:
    """Send a change to the backend, which may refuse it."""
    with backend() as client:
        return client.post(path, json=body)


def refusal(response: httpx.Response) -> str:
    """Return the backend's reason for refusing a change."""
    return f"Refused: {response.json()['detail']}"


def tools_for(claim: dict[str, Any]) -> list[BaseTool]:
    """Return the agent's tools, which work on this claim only."""
    claim_path = f"/api/claims/{claim['claim_id']}"

    @tool
    def get_claim() -> dict[str, Any]:
        """Read the claim: the customer's story, the items and the documents."""
        return get(claim_path)

    @tool
    def get_policy() -> dict[str, Any]:
        """Read the customer's policy: the trip, the plan's limits and the add-ons."""
        return get(f"/api/policies/{claim['policy_id']}")

    @tool
    def get_claim_history() -> list[dict[str, Any]]:
        """Read the customer's earlier claims."""
        return get(f"/api/customers/{claim['customer_id']}/claims")

    @tool
    def get_policy_wording() -> str:
        """Read the policy wording: what is covered and how payouts are worked out."""
        return get("/api/policy-wording")["text"]

    @tool
    def record_decision(
        outcome: Literal["approve", "decline", "refer"],
        payout: float,
        reason: str,
        policy_section: str,
    ) -> str:
        """Record the decision on the claim. This can be done only once.

        Args:
            outcome: approve, decline or refer
            payout: the payout in US dollars, or 0 to decline or refer
            reason: the reason, in two or three sentences
            policy_section: the policy section relied on, such as "3. Trip Delay"
        """
        decision = {
            "outcome": outcome,
            "payout": payout,
            "reason": reason,
            "policy_section": policy_section,
        }
        response = post(f"{claim_path}/decision", decision)
        if response.is_error:
            return refusal(response)
        if response.json()["status"] == "awaiting_signoff":
            return "Recorded. A handler must sign off this payout before it is paid."
        if outcome == "approve":
            return f"Recorded. The claim is not paid yet: now pay ${payout:,.2f}."
        return "Recorded. There is nothing to pay."

    @tool
    def pay_claim(amount: float) -> str:
        """Pay the claim, once it is approved, its approved payout in US dollars."""
        response = post(f"{claim_path}/payment", {"amount": amount})
        return refusal(response) if response.is_error else f"Paid ${amount:,.2f}."

    return [
        get_claim,
        get_policy,
        get_claim_history,
        get_policy_wording,
        record_decision,
        pay_claim,
    ]
