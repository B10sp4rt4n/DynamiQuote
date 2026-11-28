import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { fiscalObservation, reconcileFiscalObservations } from "./criteria";

const cases = JSON.parse(readFileSync(new URL("../../../tests/fixtures/cdc_criteria_cases.json", import.meta.url), "utf8")).cases as {
  id: string; values: (string | null)[]; state: string; cancelled: boolean; review: boolean;
}[];

it.each(cases)("shares CDC fiscal meanings: $id", test => {
  const { state, cancelled, review } = reconcileFiscalObservations(...test.values);
  expect({ state, cancelled, review }).toEqual({ state: test.state, cancelled: test.cancelled, review: test.review });
});

it("does not treat an unknown cancellation outcome as fiscal validity", () => {
  for (const value of [null, "not_requested", "requested", "processing", "rejected", "stamped", "new_status"])
    expect(fiscalObservation(value)).toBe("unknown");
});
