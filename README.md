# Venture database demo

**Live demo: [mw4-salud.github.io/venture-database-demo](https://mw4-salud.github.io/venture-database-demo/)**

The demo page loads `data/dashboard_sample.csv`, a larger set of fictional records.

A small data pipeline that loads startup records from several sources into
PostgreSQL or SQLite, merges duplicates, and sends conflicting data to a review
queue instead of overwriting it.

This is a simplified, independent portfolio project inspired by my experience building
venture capital data infrastructure at Marvin Ventures. All companies and records
are fictional. It does not contain Marvin Ventures' code, schema, data or workflow.

## Problem

Startup data comes from different places, and the sources do not always agree.
The same company can appear twice under slightly different domains, a sector can be
missing, or two sources can list different funding stages. If a script just
overwrites old values with new ones, good data gets lost and nobody knows where a
value came from.

## Architecture

```mermaid
flowchart LR
  A[Startup CSV] --> B[Python: clean and validate]
  B --> C[(source_records)]
  B --> D[(companies)]
  B --> E[(review_queue)]
  C --> F[SQL reports]
  D --> F
  E --> F
```

| Table | What it holds |
|---|---|
| `companies` | One row per company. The normalized domain is the primary key. |
| `source_records` | Every record that was loaded, with its source, confidence and outcome. |
| `review_queue` | Conflicts and low-confidence records that need a person to look at them. |

For each record, `pipeline.py` does the following:

1. Normalizes the domain, so `https://WWW.AURORA-DEMO.EXAMPLE/` becomes `aurora-demo.example`.
2. Checks the required fields and that confidence is between 0 and 1.
3. Skips the record if its ID was already loaded.
4. Sends it to review if its confidence is below 0.80.
5. Adds the company if the domain is new.
6. If the company exists, fills in missing fields and sends any conflicting field
   to review. The existing value stays in place.

## Technical stack

- Python 3.10 or later
- PostgreSQL through `psycopg` 3
- SQLite as the default for quick local runs, with no setup
- `unittest` for tests

## Installation

```bash
git clone https://github.com/MW4-Salud/venture-database-demo.git
cd venture-database-demo
```

### Run with SQLite

Nothing to install.

```bash
python pipeline.py
```

This creates `venture_demo.db` in the current folder.

### Run with PostgreSQL

You need a running local PostgreSQL server.

```bash
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt

createdb venture_demo
export PGDATABASE=venture_demo  # Windows PowerShell: $env:PGDATABASE="venture_demo"
python pipeline.py --postgres
psql -f sql/analysis.sql
```

The connection uses the standard PostgreSQL variables (`PGHOST`, `PGPORT`,
`PGUSER`, `PGDATABASE`). Do not commit passwords.

### Run the tests

```bash
python -m unittest discover -s tests -v
```

The tests use an in-memory SQLite database. The pipeline and `sql/analysis.sql`
were also checked on PostgreSQL 16, where the pipeline printed the same results.

## Example output

The sample file has 8 records for 4 domains.

```text
{'inserted': 3, 'enriched': 1, 'review': 3, 'unchanged': 1, 'skipped': 0}
('aurora-demo.example', 'Energy', 'Seed')
('cedar-demo.example', 'Software', 'Seed')
('harbor-demo.example', 'Healthcare', 'Pre-seed')
```

Running it a second time skips all 8 records, so nothing is loaded twice.

The review query in `sql/analysis.sql` returns:

| domain | source | field_name | current_value | proposed_value | reason |
|---|---|---|---|---|---|
| aurora-demo.example | synthetic_notes | confidence | | 0.6 | below threshold |
| aurora-demo.example | synthetic_directory | stage | Seed | Series A | conflicting sources |
| maple-demo.example | synthetic_directory | confidence | | 0.55 | below threshold |

Maple Demo is not in `companies` because its only record has low confidence.

## Limitations

- Duplicates are matched on domain only. A company with two different domains is
  stored as two companies.
- The first accepted value stays until someone reviews the conflict. There is no
  screen or command for approving a review item yet.
- Confidence scores are made-up inputs in the CSV, not the output of a model.
- One invalid row stops the whole load. The error gives the CSV line number.
- A record ID that was already loaded is skipped, even if its data has changed.
- It is built for small files and one user at a time.

## Next steps

- Add a command to approve or reject review items
- Handle updated versions of a source record
- Load data from an API as well as CSV
