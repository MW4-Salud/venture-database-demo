const PYODIDE = "https://cdn.jsdelivr.net/npm/pyodide@314.0.3/";
const byId = (id) => document.getElementById(id);

// Make an element. Text goes in as plain text, never as HTML.
function make(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text ?? "";
  return element;
}

function showView(name) {
  for (const view of document.querySelectorAll(".view")) view.hidden = view.id !== name;
  for (const button of document.querySelectorAll("nav button")) {
    button.classList.toggle("on", button.dataset.view === name);
  }
}

function showNumbers(id, numbers) {
  byId(id).replaceChildren(...Object.entries(numbers).map(([label, value]) => {
    const box = make("div");
    box.append(make("span", "", label), make("b", "", value));
    return box;
  }));
}

function showList(id, rows) {
  byId(id).replaceChildren(...rows.map(([label, value]) => {
    const item = make("li");
    item.append(make("span", "", label), make("b", "", value));
    return item;
  }));
}

function showTable(id, columns, rows) {
  const table = make("table");
  const header = table.createTHead().insertRow();
  for (const name of columns) header.append(make("th", "", name));
  const body = table.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const value of row) {
      if (value instanceof Node) line.insertCell().append(value);
      else line.insertCell().textContent = value ?? "";
    }
  }
  byId(id).replaceChildren(rows.length > 0 ? table : make("p", "mute body", "Nothing to show."));
  return [...body.rows];
}

// Let a table row be opened with a click or the Enter key.
function onPick(row, action) {
  row.className = "pick";
  row.tabIndex = 0;
  row.onclick = action;
  row.onkeydown = (event) => { if (event.key === "Enter") action(); };
}

// Python errors are long. The last line has the useful message.
function shortError(error) {
  return String(error.message || error).trim().split("\n").pop();
}

async function getFile(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("Could not load " + path);
  return new Uint8Array(await response.arrayBuffer());
}

for (const button of document.querySelectorAll("nav button")) {
  button.onclick = () => showView(button.dataset.view);
}

let python, sampleCsv;
let companies = [], reviews = [];
let reviewFilter = "all";

// Python helpers for this page. The pipeline itself comes from pipeline.py.
const SETUP = `
import json, sqlite3, sys
sys.path.insert(0, "/demo")
import pipeline

def start_over():
    global db
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys = ON")
    pipeline.initialize(db)

def run_pipeline(text):
    with open("/demo/input.csv", "w", encoding="utf-8") as file:
        file.write(text)
    records = pipeline.read_records("/demo/input.csv")
    with db:
        return json.dumps(pipeline.ingest(db, records))

def run_query(sql, params="[]"):
    cursor = db.execute(sql, json.loads(params))
    columns = [column[0] for column in cursor.description or []]
    return json.dumps({"columns": columns, "rows": cursor.fetchall()})

start_over()
`;

function query(sql, params = []) {
  return JSON.parse(python.globals.get("run_query")(sql, JSON.stringify(params)));
}

function showOverview() {
  const count = (table) => query("SELECT COUNT(*) FROM " + table).rows[0][0];
  showNumbers("numbers", {
    "Companies": count("companies"),
    "Source records": count("source_records"),
    "Sources": query("SELECT COUNT(DISTINCT source) FROM source_records").rows[0][0],
    "Waiting for review": count("review_queue"),
  });

  const stages = query("SELECT COALESCE(stage, 'Unknown'), COUNT(*) FROM companies GROUP BY stage").rows;
  const order = ["Pre-seed", "Seed", "Series A", "Series B", "Series C"];
  const place = (stage) => (order.includes(stage) ? order.indexOf(stage) : order.length);
  stages.sort((a, b) => place(a[0]) - place(b[0]));
  const highest = Math.max(1, ...stages.map((row) => row[1]));
  byId("chart").replaceChildren(...stages.map(([stage, number]) => {
    const column = make("div");
    const bar = make("i");
    bar.style.height = (number / highest) * 75 + "%";
    column.append(make("b", "", number), bar, make("span", "", stage));
    return column;
  }));

  showList("sectors", query(`SELECT COALESCE(sector, 'Unknown'), COUNT(*) FROM companies
    GROUP BY sector ORDER BY COUNT(*) DESC, sector`).rows);
  showList("sources", query(`SELECT source, COUNT(*) FROM source_records
    GROUP BY source ORDER BY COUNT(*) DESC, source`).rows);
}

function nameCell(name, domain) {
  const cell = make("div", "name");
  const text = make("div");
  text.append(make("b", "", name), make("small", "", domain));
  cell.append(make("span", "initials", name.slice(0, 2).toUpperCase()), text);
  return cell;
}

function showCompanies() {
  const search = byId("search").value.trim().toLowerCase();
  const sector = byId("sector").value;
  const stage = byId("stage").value;
  const found = companies.filter((row) =>
    (row[0] + " " + row[1]).toLowerCase().includes(search)
    && (!sector || row[2] === sector) && (!stage || row[3] === stage));
  byId("company-count").textContent = found.length + " of " + companies.length + " companies";
  closeCompany();
  const lines = showTable("company-table", ["Company", "Sector", "Stage", "Records", "Needs review"],
    found.map(([domain, name, sector, stage, records, review]) =>
      [nameCell(name, domain), sector ?? "Unknown", stage ?? "Unknown", records, review || "None"]));
  lines.forEach((line, i) => onPick(line, () => openCompany(found[i], line)));
}

function openCompany([domain, name, sector, stage], line) {
  closeCompany();
  line.classList.add("on");
  const close = make("button", "btn", "Close");
  close.onclick = closeCompany;
  const records = query(`SELECT source, name, sector, stage, confidence, disposition
    FROM source_records WHERE domain = ? ORDER BY record_id`, [domain]).rows;
  const timeline = make("ul", "timeline");
  for (const [source, , recordSector, recordStage, confidence, outcome] of records) {
    const item = make("li");
    item.append(make("b", "", source), make("div", "", `${recordSector ?? "No sector"}, ${recordStage ?? "no stage"}`),
      make("div", "mute", `Confidence ${confidence}. Outcome: ${outcome}`));
    timeline.append(item);
  }
  byId("detail").replaceChildren(close, make("h2", "", name), make("p", "mute", domain),
    make("p", "", `${sector ?? "Unknown sector"}, ${stage ?? "unknown stage"}`),
    make("h3", "row", "Source history"), timeline);
  byId("detail").hidden = false;
  byId("split").classList.add("open");
}

function closeCompany() {
  byId("detail").hidden = true;
  byId("split").classList.remove("open");
  for (const line of document.querySelectorAll("tr.on")) line.classList.remove("on");
}

function recordBox(title, name, domain, facts) {
  const box = make("div");
  const list = make("dl");
  for (const [label, value] of Object.entries(facts)) {
    const pair = make("div");
    pair.append(make("dt", "", label), make("dd", "", value ?? "Missing"));
    list.append(pair);
  }
  box.append(make("p", "mute", title), make("h3", "", name), make("p", "mute", domain), list);
  return box;
}

function showReviews() {
  const isConflict = (row) => row.field !== "confidence";
  const groups = {
    all: ["All pending", reviews],
    conflicts: ["Conflicts", reviews.filter(isConflict)],
    low: ["Low confidence", reviews.filter((row) => !isConflict(row))],
  };
  byId("review-badge").textContent = reviews.length;
  byId("chips").replaceChildren(...Object.entries(groups).map(([key, [label, rows]]) => {
    const chip = make("button", key === reviewFilter ? "chip on" : "chip", `${label} ${rows.length}`);
    chip.onclick = () => { reviewFilter = key; showReviews(); };
    return chip;
  }));

  byId("cards").replaceChildren(...groups[reviewFilter][1].map((row) => {
    const card = make("div", "card");
    const pair = make("div", "compare");
    pair.append(
      row.company
        ? recordBox("Current record", row.company[0], row.domain, { Sector: row.company[1], Stage: row.company[2] })
        : recordBox("Current record", "Not in the database", row.domain, { Reason: "No trusted record yet" }),
      recordBox("New record from " + row.source, row.name, row.domain,
        { Sector: row.sector, Stage: row.stage, Confidence: row.confidence }));
    card.append(make("p", "", isConflict(row) ? "Sources disagree" : "Low confidence"), pair,
      make("span", "tag", isConflict(row)
        ? `${row.field}: "${row.current}" or "${row.proposed}"`
        : `Confidence ${row.confidence} is below 0.80`));
    return card;
  }));
  if (groups[reviewFilter][1].length === 0) byId("cards").append(make("p", "mute", "Nothing to review."));
}

function fillSelect(id, label, values) {
  byId(id).replaceChildren(new Option(label, ""), ...values.filter(Boolean).sort().map((value) => new Option(value, value)));
}

function refresh() {
  companies = query(`SELECT c.domain, c.name, c.sector, c.stage,
    (SELECT COUNT(*) FROM source_records s WHERE s.domain = c.domain),
    (SELECT COUNT(*) FROM review_queue r JOIN source_records s ON r.record_id = s.record_id WHERE s.domain = c.domain)
    FROM companies c ORDER BY c.name`).rows;
  const details = new Map(companies.map((row) => [row[0], row.slice(1, 4)]));
  reviews = query(`SELECT s.domain, s.source, s.name, s.sector, s.stage, s.confidence,
    r.field_name, r.current_value, r.proposed_value
    FROM review_queue r JOIN source_records s ON r.record_id = s.record_id
    ORDER BY r.field_name = 'confidence', s.domain`).rows
    .map(([domain, source, name, sector, stage, confidence, field, current, proposed]) =>
      ({ domain, source, name, sector, stage, confidence, field, current, proposed, company: details.get(domain) }));
  fillSelect("sector", "All sectors", [...new Set(companies.map((row) => row[2]))]);
  fillSelect("stage", "All stages", [...new Set(companies.map((row) => row[3]))]);
  showOverview();
  showCompanies();
  showReviews();
}

function runPipeline() {
  byId("error").textContent = "";
  try {
    showNumbers("counts", JSON.parse(python.globals.get("run_pipeline")(byId("csv").value)));
    refresh();
  } catch (error) {
    byId("error").textContent = shortError(error);
  }
}

function startOver() {
  python.globals.get("start_over")();
  byId("csv").value = sampleCsv;
  byId("error").textContent = "";
  byId("counts").replaceChildren();
  refresh();
}

function runQuery() {
  byId("sql-error").textContent = "";
  try {
    const answer = query(byId("sql-text").value);
    showTable("answer", answer.columns, answer.rows);
  } catch (error) {
    byId("answer").replaceChildren();
    byId("sql-error").textContent = shortError(error);
  }
}

// Use the queries in sql/analysis.sql as the examples.
function loadExamples(text) {
  for (const part of text.split(";")) {
    const match = part.trim().match(/^-- (.+)\n([\s\S]+)$/);
    if (match) byId("examples").append(new Option(match[1], match[2]));
  }
  byId("sql-text").value = byId("examples").value;
}

try {
  const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
  python = await loadPyodide({ indexURL: PYODIDE });
  python.FS.mkdirTree("/demo/sql");
  for (const path of ["pipeline.py", "sql/schema.sql"]) {
    python.FS.writeFile("/demo/" + path, await getFile(path));
  }
  const decoder = new TextDecoder();
  sampleCsv = decoder.decode(await getFile("data/dashboard_sample.csv"));
  loadExamples(decoder.decode(await getFile("sql/analysis.sql")));
  python.runPython(SETUP);

  byId("csv").value = sampleCsv;
  byId("run").onclick = runPipeline;
  byId("reset").onclick = startOver;
  byId("query").onclick = runQuery;
  byId("examples").onchange = () => { byId("sql-text").value = byId("examples").value; };
  for (const id of ["search", "sector", "stage"]) byId(id).oninput = showCompanies;
  for (const id of ["run", "reset", "query"]) byId(id).disabled = false;
  runPipeline();
  runQuery();
  byId("status").textContent = "Demo with fictional companies. Independent portfolio project by Matthew Salud.";
} catch (error) {
  byId("status").textContent = "The demo could not load: " + shortError(error) + ". Refresh the page to try again.";
}
