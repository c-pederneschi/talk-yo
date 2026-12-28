import test from "node:test";
import assert from "node:assert/strict";
import { validateMessage } from "../src/lib/chat-message.js";

test("trims message text and sender name", () => {
  assert.deepEqual(validateMessage({ name: " Ana ", text: " Olá! " }), {
    name: "Ana",
    text: "Olá!",
    image: null,
  });
});

test("accepts emoji in messages", () => {
  assert.equal(validateMessage({ name: "Ana", text: "Oi 👋" }).text, "Oi 👋");
});

test("rejects empty messages and invalid names or text", () => {
  assert.equal(validateMessage({ name: "Ana", text: " " }), null);
  assert.equal(validateMessage({ name: " ".repeat(3), text: "Oi" }), null);
  assert.equal(validateMessage({ name: "a".repeat(25), text: "Oi" }), null);
  assert.equal(validateMessage({ name: "Ana", text: "a".repeat(2001) }), null);
  assert.equal(validateMessage(null), null);
});

test("accepts supported images with a matching file signature", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString("base64");
  assert.deepEqual(validateMessage({ name: "Ana", text: "", image: `data:image/png;base64,${png}` }), {
    name: "Ana",
    text: "",
    image: `data:image/png;base64,${png}`,
  });
});

test("rejects unsupported, malformed, or oversized images", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString("base64");
  assert.equal(validateMessage({ name: "Ana", text: "Oi", image: "data:image/svg+xml;base64,PHN2Zz4=" }), null);
  assert.equal(validateMessage({ name: "Ana", text: "Oi", image: `data:image/jpeg;base64,${png}` }), null);
  assert.equal(validateMessage({ name: "Ana", text: "Oi", image: `data:image/png;base64,${"A".repeat(2800000)}` }), null);
});
