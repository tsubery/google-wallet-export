import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { categoryFromIcon } from "../src/categories.js";

const ICONS = "https://www.gstatic.com/pay/images/category_icons/";

describe("categoryFromIcon", () => {
  it("names known categories", () => {
    assert.deepEqual(categoryFromIcon(`${ICONS}food_drink_new_small_lt.png`), { id: "food_drink", label: "Food & drink" });
    assert.deepEqual(categoryFromIcon(`${ICONS}health_small_lt.png`), { id: "health", label: "Health" });
    assert.deepEqual(categoryFromIcon(`${ICONS}travel_small_dk.png?v=2`), { id: "travel", label: "Travel" });
  });

  it("derives a label for categories it hasn't seen", () => {
    assert.deepEqual(categoryFromIcon(`${ICONS}bills_utilities_small_lt.png`), { id: "bills_utilities", label: "Bills utilities" });
  });

  it("ignores merchant logos and missing icons", () => {
    assert.equal(categoryFromIcon("https://encrypted-tbn1.gstatic.com/images?q=tbn:abc"), null);
    assert.equal(categoryFromIcon(null), null);
  });
});
