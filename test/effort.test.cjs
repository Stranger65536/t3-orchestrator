const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");

const root = join(__dirname, "..");
const manifest = JSON.parse(readFileSync(join(root, "plugin.json"), "utf8"));
const program = manifest.entries.web.map((file) => readFileSync(join(root, file), "utf8")).join("\n");
const document = { querySelectorAll: () => [] };
const { detailProps, updateEffortDetails, childSelections } = compileFunction(
  `${program}\nreturn { detailProps, updateEffortDetails, childSelections };`, ["host", "document"]
)({ register() {}, settings() {}, React: {}, h() {}, storage: {}, t3: {} }, document);

// Component names are whatever the minifier chose, so none of these carry a meaning.
function fiber(...levels) {
  return levels.reduceRight((parent, memoizedProps, i) =>
    ({ type: { name: "q" + i }, memoizedProps, return: parent }), null);
}

const selection = { instanceId: "claudeAgent", model: "claude-sonnet-5-6", options: [{ id: "effort", value: "xhigh" }] };

function rowCell(rowId, chain) {
  const appended = [];
  const cell = {
    tagName: "SPAN",
    classList: { length: 1 },
    firstChild: { nodeValue: "Sonnet 5.6" },
    matches: (query) => query === "span.shrink-0",
    closest: () => ({ getAttribute: () => rowId }),
    querySelector: () => appended[0] ?? null,
    append: (node) => appended.push(node),
  };
  cell.parentElement = { firstElementChild: cell, matches: () => true, children: [cell] };
  if (chain) cell.__reactFiber$x = chain;
  return { cell, appended };
}

function run(cell) {
  document.querySelectorAll = (query) => (query.startsWith("div.") ? [cell] : []);
  document.createElement = () => ({ matches: () => true });
  updateEffortDetails({});
}

test("components are recognised by their props, whatever they are called", () => {
  const row = { subagent: { model: "m" } };
  assert.equal(detailProps({ __reactFiber$x: fiber({ title: "t" }, { row }) }).kind, "row");
  assert.equal(detailProps({ __reactFiber$x: fiber({ modelLabel: "Sonnet", thread: {} }) }).kind, "session");
  assert.equal(
    detailProps({ __reactFiber$x: fiber({ model: "m", providerInstanceId: "p", modelSelection: undefined }) }).kind,
    "detail"
  );
  assert.equal(detailProps({ __reactFiber$x: fiber({ unrelated: true }) }), undefined);
  assert.equal(detailProps({}), undefined);
});

test("a subagent row takes effort from its child thread without any React data", () => {
  childSelections.set("child-1", selection);
  const { cell, appended } = rowCell("child-1");
  run(cell);
  assert.equal(appended[0].textContent, " · Extra high");
});

test("a row with no matching thread gets no label", () => {
  const { cell, appended } = rowCell("unknown");
  run(cell);
  assert.equal(appended.length, 0);
});

test("the recorded launch effort wins over the child thread", () => {
  childSelections.set("child-2", selection);
  const launch = { ...selection, options: [{ id: "effort", value: "low" }] };
  const { cell, appended } = rowCell("child-2", fiber({ row: { subagent: { modelSelection: launch } } }));
  run(cell);
  assert.equal(appended[0].textContent, " · Low");
});
