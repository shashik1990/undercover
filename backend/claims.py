"""The claims queue: reading, deciding, signing off and paying claims."""

import json
import sqlite3
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException

from backend.database import database, read_data
from backend.models import (
    Claim,
    ClaimSummary,
    DecisionInput,
    PaymentInput,
    SignOffInput,
    StartInput,
    Status,
    Step,
    StepInput,
)

router = APIRouter(prefix="/api/claims")


def now() -> str:
    """Return the current time in UTC."""
    return datetime.now(UTC).isoformat(timespec="seconds")


def approval_limit() -> float:
    """Return the largest payout that needs no sign-off."""
    return read_data("company.json")["payout_approval_limit"]


def load_claim(db: sqlite3.Connection, claim_id: str) -> Claim:
    """Return a claim with where it stands, or a 404 if there is no such claim."""
    row = db.execute("SELECT * FROM claims WHERE claim_id = ?", [claim_id]).fetchone()
    if not row:
        raise HTTPException(404, f"There is no claim {claim_id}.")
    decision = db.execute("SELECT * FROM decisions WHERE claim_id = ?", [claim_id])
    signoff = db.execute("SELECT * FROM signoffs WHERE claim_id = ?", [claim_id])
    payment = db.execute("SELECT * FROM payments WHERE claim_id = ?", [claim_id])
    progress = {
        "status": row["status"],
        "decision": decision.fetchone(),
        "signoff": signoff.fetchone(),
        "payment": payment.fetchone(),
    }
    return Claim(**json.loads(row["data"]) | progress)


def require_status(claim: Claim, *allowed: Status) -> None:
    """Refuse a change that the claim's status does not allow."""
    if claim.status not in allowed:
        status = claim.status.replace("_", " ")
        raise HTTPException(
            409, f"{claim.claim_id} is {status}, so this can't be done."
        )


def set_status(db: sqlite3.Connection, claim_id: str, status: Status) -> None:
    """Move a claim to a new status."""
    db.execute("UPDATE claims SET status = ? WHERE claim_id = ?", [status, claim_id])


def pay(db: sqlite3.Connection, claim: Claim, amount: float) -> None:
    """Record a payment, or refuse it if the claim can't be paid that amount."""
    decision = claim.decision
    if not decision or decision.outcome != "approve":
        raise HTTPException(409, f"{claim.claim_id} is not approved.")
    if claim.payment:
        raise HTTPException(409, f"{claim.claim_id} is already paid.")
    if decision.payout > approval_limit() and not claim.signoff:
        raise HTTPException(
            409, f"The payout on {claim.claim_id} needs a handler's sign-off first."
        )
    if amount != decision.payout:
        raise HTTPException(409, f"The approved payout is ${decision.payout:,.2f}.")
    db.execute("INSERT INTO payments VALUES (?, ?, ?)", [claim.claim_id, amount, now()])


@router.get("", operation_id="list_claims")
def list_claims() -> list[ClaimSummary]:
    """List the claims queue, in order."""
    with database() as db:
        rows = db.execute("""
            SELECT claims.*, outcome, payout,
                json_extract(customers.data, '$.name') AS customer_name
            FROM claims JOIN customers USING (customer_id)
                LEFT JOIN decisions USING (claim_id)
            ORDER BY claim_id
        """).fetchall()
    return [ClaimSummary(**json.loads(row["data"]) | row) for row in rows]


@router.get("/{claim_id}", operation_id="get_claim")
def get_claim(claim_id: str) -> Claim:
    """Get one claim in full, with its decision, sign-off and payment."""
    with database() as db:
        return load_claim(db, claim_id)


@router.post("/{claim_id}/start", operation_id="start_claim")
def start_claim(claim_id: str, start: StartInput) -> Claim:
    """Start work on a claim, or start it again if an earlier run failed."""
    with database() as db:
        require_status(load_claim(db, claim_id), "waiting", "in_progress")
        set_status(db, claim_id, "in_progress")
        db.execute(
            "UPDATE claims SET thread_id = ? WHERE claim_id = ?",
            [start.thread_id, claim_id],
        )
        db.execute("DELETE FROM steps WHERE claim_id = ?", [claim_id])
        return load_claim(db, claim_id)


@router.get("/{claim_id}/steps", operation_id="list_steps")
def list_steps(claim_id: str) -> list[Step]:
    """List what the agent has done on a claim, in order."""
    with database() as db:
        load_claim(db, claim_id)
        rows = db.execute(
            "SELECT * FROM steps WHERE claim_id = ? ORDER BY step_id", [claim_id]
        ).fetchall()
    return [Step(**row) for row in rows]


@router.post("/{claim_id}/steps", operation_id="record_step", status_code=204)
def record_step(claim_id: str, step: StepInput) -> None:
    """Record one step of the agent's work on a claim."""
    with database() as db:
        claim = load_claim(db, claim_id)
        require_status(claim, "in_progress", "awaiting_signoff", "decided")
        db.execute(
            "INSERT INTO steps (claim_id, kind, name, content, created_at)"
            " VALUES (?, ?, ?, ?, ?)",
            [claim_id, step.kind, step.name, step.content, now()],
        )


@router.post("/{claim_id}/decision", operation_id="record_decision")
def record_decision(claim_id: str, decision: DecisionInput) -> Claim:
    """Record the decision on a claim that is in progress."""
    with database() as db:
        require_status(load_claim(db, claim_id), "in_progress")
        db.execute(
            "INSERT INTO decisions VALUES (?, ?, ?, ?, ?, ?)",
            [
                claim_id,
                decision.outcome,
                decision.payout,
                decision.reason,
                decision.policy_section,
                now(),
            ],
        )
        over_limit = decision.payout > approval_limit()
        set_status(db, claim_id, "awaiting_signoff" if over_limit else "decided")
        return load_claim(db, claim_id)


@router.post("/{claim_id}/payment", operation_id="pay_claim")
def pay_claim(claim_id: str, payment: PaymentInput) -> Claim:
    """Pay an approved claim its approved payout."""
    with database() as db:
        pay(db, load_claim(db, claim_id), payment.amount)
        return load_claim(db, claim_id)


@router.post("/{claim_id}/signoff", operation_id="sign_off_claim")
def sign_off_claim(claim_id: str, signoff: SignOffInput) -> Claim:
    """Sign off a payout over the approval limit and release its payment."""
    handlers = {h["handler_id"]: h for h in read_data("handlers.json")}
    handler = handlers.get(signoff.handler_id)
    if not handler:
        raise HTTPException(404, f"There is no handler {signoff.handler_id}.")
    if not handler["can_approve_over_limit"]:
        raise HTTPException(403, f"{handler['name']} can't sign off payouts.")
    with database() as db:
        require_status(load_claim(db, claim_id), "awaiting_signoff")
        db.execute(
            "INSERT INTO signoffs VALUES (?, ?, ?, ?)",
            [claim_id, handler["handler_id"], handler["name"], now()],
        )
        set_status(db, claim_id, "decided")
        decision = db.execute(
            "SELECT payout FROM decisions WHERE claim_id = ?", [claim_id]
        ).fetchone()
        pay(db, load_claim(db, claim_id), decision["payout"])
        return load_claim(db, claim_id)
