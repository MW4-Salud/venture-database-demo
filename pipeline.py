"""Load synthetic startup records, preserve provenance and flag conflicts."""
import argparse
import csv
from pathlib import Path
import re
import sqlite3
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
FIELDS = ("name", "sector", "stage")
MIN_CONFIDENCE = 0.80


def normalize_domain(value):
    value = value.strip().lower()
    try:
        parsed = urlsplit(value if "://" in value else "//" + value)
        domain = parsed.hostname or ""
    except ValueError as exc:
        raise ValueError("invalid domain") from exc
    if domain.startswith("www."):
        domain = domain[4:]
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}", domain):
        raise ValueError(f"invalid domain: {value}")
    return domain


def read_records(path):
    records = []
    with Path(path).open(newline="", encoding="utf-8") as file:
        for line, row in enumerate(csv.DictReader(file), start=2):
            try:
                record = {key: (row[key] or "").strip() for key in
                          ("record_id", "domain", "source", *FIELDS, "confidence")}
                record["domain"] = normalize_domain(record["domain"])
                record["confidence"] = float(record["confidence"])
                if not all(record[key] for key in ("record_id", "source", "name")):
                    raise ValueError("record ID, source and name are required")
                if not 0 <= record["confidence"] <= 1:
                    raise ValueError("confidence must be between 0 and 1")
                for key in ("sector", "stage"):
                    record[key] = record[key] or None
            except (KeyError, ValueError) as exc:
                raise ValueError(f"CSV line {line}: {exc}") from exc
            records.append(record)
    return records


def execute(connection, query, params=()):
    # Queries are static; only values use parameters.
    if not isinstance(connection, sqlite3.Connection):
        query = query.replace("?", "%s")
    return connection.execute(query, params)


def initialize(connection):
    for statement in (ROOT / "sql/schema.sql").read_text().split(";"):
        if statement.strip():
            execute(connection, statement)


def review(connection, record_id, field, old, new, reason):
    execute(connection, """INSERT INTO review_queue
        (record_id, field_name, current_value, proposed_value, reason)
        VALUES (?, ?, ?, ?, ?)""", (record_id, field, old, new, reason))


def ingest(connection, records):
    counts = {"inserted": 0, "enriched": 0, "review": 0,
              "unchanged": 0, "skipped": 0}
    for row in records:
        record_id, domain = row["record_id"], row["domain"]
        if execute(connection, "SELECT 1 FROM source_records WHERE record_id = ?",
                   (record_id,)).fetchone():
            counts["skipped"] += 1
            continue
        existing = execute(connection, """SELECT name, sector, stage
            FROM companies WHERE domain = ?""", (domain,)).fetchone()
        values = tuple(row[key] for key in FIELDS)
        disposition = "unchanged"
        reviews = []
        if row["confidence"] < MIN_CONFIDENCE:
            disposition = "review"
            reviews.append(("confidence", None, str(row["confidence"]), "below threshold"))
        elif existing is None:
            execute(connection, "INSERT INTO companies VALUES (?, ?, ?, ?, ?)",
                    (domain, *values, record_id))
            disposition = "inserted"
        else:
            merged = list(existing)
            for i, field in enumerate(FIELDS):
                if values[i] is None:
                    continue
                if existing[i] is None:
                    merged[i] = values[i]
                elif existing[i].casefold() != values[i].casefold():
                    reviews.append((field, existing[i], values[i], "conflicting sources"))
            if merged != list(existing):
                execute(connection, """UPDATE companies SET name = ?, sector = ?,
                    stage = ? WHERE domain = ?""", (*merged, domain))
            if reviews:
                disposition = "review"
            elif merged != list(existing):
                disposition = "enriched"

        execute(connection, """INSERT INTO source_records
            (record_id, domain, source, name, sector, stage, confidence, disposition)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (record_id, domain, row["source"], *values, row["confidence"], disposition))
        for field, old, new, reason in reviews:
            review(connection, record_id, field, old, new, reason)
        counts[disposition] += 1
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", default=str(ROOT / "data/startups.csv"))
    parser.add_argument("--sqlite", default="venture_demo.db")
    parser.add_argument("--postgres", action="store_true",
                        help="Use PostgreSQL via standard PG* environment variables")
    args = parser.parse_args()
    records = read_records(args.csv)
    if args.postgres:
        import psycopg
        connection = psycopg.connect()
    else:
        connection = sqlite3.connect(args.sqlite)
        connection.execute("PRAGMA foreign_keys = ON")
    try:
        with connection:
            initialize(connection)
            print(ingest(connection, records))
            for row in execute(connection,
                               "SELECT domain, sector, stage FROM companies ORDER BY domain"):
                print(tuple(row))
    finally:
        connection.close()


if __name__ == "__main__":
    main()
