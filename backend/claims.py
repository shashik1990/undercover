"""The claims queue."""

import json
import sqlite3

from fastapi import APIRouter, HTTPException

from backend.database import database
from backend.models import Claim, ClaimSummary

router = APIRouter(prefix="/api/claims")


def find_claim(db: sqlite3.Connection, claim_id: str) -> sqlite3.Row:
    """Return a claim's row, or a 404 if there is no such claim."""
    row = db.execute("SELECT * FROM claims WHERE claim_id = ?", [claim_id]).fetchone()
    if not row:
        raise HTTPException(404, f"There is no claim {claim_id}.")
    return row


def load_claim(db: sqlite3.Connection, claim_id: str) -> Claim:
    """Return a claim with where it stands."""
    row = find_claim(db, claim_id)
    return Claim(**json.loads(row["data"]) | {"status": row["status"]})


@router.get("", operation_id="list_claims")
def list_claims() -> list[ClaimSummary]:
    """List the claims queue, in order."""
    with database() as db:
        rows = db.execute("""
            SELECT claims.*, json_extract(customers.data, '$.name') AS customer_name
            FROM claims JOIN customers USING (customer_id) ORDER BY claim_id
        """).fetchall()
    return [ClaimSummary(**json.loads(row["data"]) | dict(row)) for row in rows]


@router.get("/{claim_id}", operation_id="get_claim")
def get_claim(claim_id: str) -> Claim:
    """Get one claim in full."""
    with database() as db:
        return load_claim(db, claim_id)
