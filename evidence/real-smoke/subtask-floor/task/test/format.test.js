import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCents } from "../src/utils/format.js";

test("zero", () => assert.equal(formatCents(0), "$0.00"));
test("small", () => assert.equal(formatCents(105), "$1.05"));
test("negative", () => assert.equal(formatCents(-1250), "-$12.50"));
test("thousands", () => assert.equal(formatCents(123456), "$1,234.56"));
