-- Deal pipeline by current funding stage.
SELECT stage, COUNT(*) AS companies
FROM companies GROUP BY stage ORDER BY companies DESC, stage;

-- Source coverage per company.
SELECT c.domain, COUNT(s.record_id) AS source_count
FROM companies c LEFT JOIN source_records s ON c.domain = s.domain
GROUP BY c.domain ORDER BY source_count DESC, c.domain;

-- Conflicts and low-confidence records that require manual review.
SELECT s.domain, s.source, r.field_name, r.current_value,
       r.proposed_value, r.reason
FROM review_queue r JOIN source_records s ON r.record_id = s.record_id
ORDER BY s.domain, r.field_name;
