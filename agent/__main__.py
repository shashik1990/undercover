"""Work every waiting claim, or the claims named: uv run -m agent [CLM-1001]."""

import sys
from typing import Any
from uuid import uuid4

from agent.main import run
from agent.tools import get


def waiting_claims() -> list[str]:
    """Return the ids of the claims that are waiting, in queue order."""
    return [c["claim_id"] for c in get("/api/claims") if c["status"] == "waiting"]


def is_unpaid(claim: dict[str, Any]) -> bool:
    """Tell whether the agent approved a claim it could pay, and did not pay it."""
    approved = claim["decision"]["outcome"] == "approve"
    return approved and claim["status"] == "decided" and not claim["payment"]


def report(claim: dict[str, Any]) -> str:
    """Describe where the agent left a claim."""
    decision = claim["decision"]
    if not decision:
        return "FAILED: the agent finished without a decision"
    result = decision["outcome"]
    if result == "approve":
        result += f" ${decision['payout']:,.2f}, "
        result += "paid" if claim["payment"] else "waiting for sign-off"
    if is_unpaid(claim):
        result = f"FAILED: approved ${decision['payout']:,.2f} but not paid"
    return f"{result}\n  {decision['reason']}\n  Policy: {decision['policy_section']}"


def main(claim_ids: list[str]) -> int:
    """Work the claims in turn and return how many were left unfinished."""
    failed = 0
    for claim_id in claim_ids or waiting_claims():
        print(f"{claim_id}: ", end="", flush=True)
        claim = run(claim_id, str(uuid4()))
        print(report(claim))
        failed += not claim["decision"] or is_unpaid(claim)
    return failed


if __name__ == "__main__":
    sys.exit(1 if main(sys.argv[1:]) else 0)
