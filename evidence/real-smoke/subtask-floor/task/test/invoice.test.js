import { test } from "node:test";
import assert from "node:assert/strict";
import { splitInvoice } from "../src/payments/invoice.js";

test("even split", () => assert.deepEqual(splitInvoice(100, [1, 1]), [50, 50]));
test("remainder goes to largest fraction then earliest", () => assert.deepEqual(splitInvoice(100, [1, 1, 1]), [34, 33, 33]));
test("weighted remainder", () => assert.deepEqual(splitInvoice(100, [1, 2, 5]), [13, 25, 62]));
test("rejects negative total", () => assert.throws(() => splitInvoice(-5, [1, 1]), /negative/i));
