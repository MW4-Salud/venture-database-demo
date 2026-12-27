from pathlib import Path
import sqlite3
import tempfile
import unittest

from pipeline import ROOT, ingest, initialize, normalize_domain, read_records


class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys = ON")
        initialize(self.db)

    def tearDown(self):
        self.db.close()

    def test_normalization(self):
        self.assertEqual(normalize_domain("https://WWW.AURORA-DEMO.EXAMPLE/"),
                         "aurora-demo.example")

    def test_invalid_domain(self):
        for bad in ("", "not a domain", "localhost"):
            with self.assertRaisesRegex(ValueError, "invalid domain"):
                normalize_domain(bad)

    def test_invalid_confidence_reports_the_csv_line(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bad.csv"
            path.write_text("record_id,domain,source,name,sector,stage,confidence\n"
                            "X1,test.example,manual,Test,Energy,Seed,1.5\n")
            with self.assertRaisesRegex(ValueError, "CSV line 2: confidence"):
                read_records(path)

    def test_load_and_review(self):
        counts = ingest(self.db, read_records(ROOT / "data/startups.csv"))
        self.assertEqual(counts, {"inserted": 3, "enriched": 1, "review": 3,
                                 "unchanged": 1, "skipped": 0})
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM companies").fetchone()[0], 3)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM review_queue").fetchone()[0], 3)
        self.assertEqual(self.db.execute(
            "SELECT stage FROM companies WHERE domain = 'aurora-demo.example'").fetchone()[0],
            "Seed")
        self.assertEqual(self.db.execute(
            "SELECT sector FROM companies WHERE domain = 'cedar-demo.example'").fetchone()[0],
            "Software")

    def test_conflict_is_queued_with_both_values(self):
        ingest(self.db, read_records(ROOT / "data/startups.csv"))
        row = self.db.execute("""SELECT field_name, current_value, proposed_value
            FROM review_queue WHERE record_id = 'S002'""").fetchone()
        self.assertEqual(row, ("stage", "Seed", "Series A"))

    def test_idempotent_reload(self):
        rows = read_records(ROOT / "data/startups.csv")
        ingest(self.db, rows)
        self.assertEqual(ingest(self.db, rows)["skipped"], len(rows))
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM source_records").fetchone()[0], 8)


if __name__ == "__main__":
    unittest.main()
