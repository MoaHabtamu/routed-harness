import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify } from "./slug.js";
test("basic", () => assert.equal(slugify("Hello World"), "hello-world"));
test("punctuation collapses", () => assert.equal(slugify("Hello,  World!"), "hello-world"));
test("trims dashes", () => assert.equal(slugify("  --Rust & Go--  "), "rust-go"));
