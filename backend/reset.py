"""Put the database back to the starting records: uv run -m backend.reset."""

from backend.database import reset

if __name__ == "__main__":
    reset()
    print("The database is back to its starting records.")
