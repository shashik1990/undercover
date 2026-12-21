"""The SQLite database, filled from UnderCover's records in data/."""

import json
import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

BACKEND = Path(__file__).parent
DATA = BACKEND.parent / "data"

TABLES = {
    "customers": "customer_id TEXT PRIMARY KEY, data TEXT NOT NULL",
    "policies": "policy_id TEXT PRIMARY KEY, data TEXT NOT NULL",
    "claims": """
        claim_id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customers,
        data TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting',
        thread_id TEXT
    """,
    "steps": """
        step_id INTEGER PRIMARY KEY,
        claim_id TEXT NOT NULL REFERENCES claims,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
    """,
    "decisions": """
        claim_id TEXT PRIMARY KEY REFERENCES claims,
        outcome TEXT NOT NULL,
        payout REAL NOT NULL,
        reason TEXT NOT NULL,
        policy_section TEXT NOT NULL,
        decided_at TEXT NOT NULL
    """,
    "signoffs": """
        claim_id TEXT PRIMARY KEY REFERENCES claims,
        handler_id TEXT NOT NULL,
        handler_name TEXT NOT NULL,
        signed_off_at TEXT NOT NULL
    """,
    "payments": """
        claim_id TEXT PRIMARY KEY REFERENCES claims,
        amount REAL NOT NULL,
        paid_at TEXT NOT NULL
    """,
}


def read_data(name: str) -> Any:
    """Read one of the JSON files in data/."""
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def as_dict(cursor: sqlite3.Cursor, row: tuple[Any, ...]) -> dict[str, Any]:
    """Return a row as a dictionary."""
    names = [column[0] for column in cursor.description]
    return dict(zip(names, row, strict=True))


@contextmanager
def database() -> Iterator[sqlite3.Connection]:
    """Open the database for one transaction, which rolls back on an error."""
    path = os.getenv("UNDERCOVER_DB") or BACKEND / "undercover.db"
    db = sqlite3.connect(path, isolation_level=None)
    db.row_factory = as_dict
    try:
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("BEGIN IMMEDIATE")
        yield db
        db.execute("COMMIT")
    finally:
        db.close()


def set_up() -> None:
    """Create the tables, and fill them if there are no claims yet."""
    with database() as db:
        for table, columns in TABLES.items():
            db.execute(f"CREATE TABLE IF NOT EXISTS {table} ({columns})")
        if not db.execute("SELECT 1 FROM claims").fetchone():
            fill(db)


def reset() -> None:
    """Put the database back to the starting records."""
    with database() as db:
        for table in reversed(TABLES):
            db.execute(f"DROP TABLE IF EXISTS {table}")
    set_up()


def fill(db: sqlite3.Connection) -> None:
    """Add the customers, the policies and the claims queue."""
    db.executemany(
        "INSERT INTO customers VALUES (?, ?)",
        [(c["customer_id"], json.dumps(c)) for c in read_data("customers.json")],
    )
    db.executemany(
        "INSERT INTO policies VALUES (?, ?)",
        [(p["policy_id"], json.dumps(p)) for p in read_data("policies.json")],
    )
    db.executemany(
        "INSERT INTO claims (claim_id, customer_id, data) VALUES (?, ?, ?)",
        [
            (c["claim_id"], c["customer_id"], json.dumps(c))
            for c in read_data("claims.json")
        ],
    )
