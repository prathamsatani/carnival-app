import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { classify, readSheet } from "./import";

test("classify sorts rows into matched, new, decide and rejected", () => {
  const people = [
    { id: 1, full_name: "Priya Shah", mobile_key: "+16175550101", approved: false },
    { id: 2, full_name: "Raj Patel", mobile_key: "+16175550102", approved: false },
    { id: 3, full_name: "Mira Patel", mobile_key: "+16175550102", approved: false },
  ];
  const out = classify([
    { name: "Priya Shah", mobile: "(617) 555-0101" },
    { name: "New Person", mobile: "617-555-0199" },
    { name: "mira  patel", mobile: "6175550102" },   // shared phone, name settles it
    { name: "Someone", mobile: "6175550102" },       // shared phone, name doesn't
    { name: "", mobile: "6175550101" },
    { name: "Bad", mobile: "12" },
    { name: "Priya Shah", mobile: "+1 617 555 0101" }, // duplicate row
  ], people);
  assert.deepEqual(out.map((r) => [r.row, r.status, r.attendeeId]), [
    [2, "matched", 1], [3, "new", undefined], [4, "matched", 3], [5, "decide", undefined],
    [6, "rejected", undefined], [7, "rejected", undefined], [8, "rejected", undefined],
  ]);
});

test("readSheet matches columns without case and ignores extras", () => {
  const ws = XLSX.utils.aoa_to_sheet([["Mobile", "NAME", "Extra"], ["6175550101", "Priya", "x"]]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "S");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  assert.deepEqual(readSheet(buf), [{ name: "Priya", mobile: "6175550101" }]);
  assert.deepEqual(readSheet(Buffer.from("name,mobile\nRaj,6175550102\n")), [{ name: "Raj", mobile: "6175550102" }]);
});
