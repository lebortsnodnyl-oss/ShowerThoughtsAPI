import test from "node:test";
import assert from "node:assert/strict";
import { cosineSimilarity, isQualityThought, lexicalSimilarity, normalizeText } from "../src/index.ts";

test("normalization removes punctuation and folds case", () => {
  assert.equal(normalizeText("Time—flies!"), "time flies");
});

test("lexical similarity catches paraphrase-like overlap", () => {
  assert.ok(lexicalSimilarity("A calendar puts the future into boxes.", "Calendars put our future in little boxes.") >= 0.2);
  assert.equal(lexicalSimilarity("Ocean waves carry sound.", "Calendars keep dates together."), 0);
});

test("cosine similarity handles matching, orthogonal, and invalid vectors", () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1], [1, 0]), 0);
});

test("quality checks accept a concise observation", () => {
  assert.equal(isQualityThought("A calendar turns the future into a collection of numbered boxes."), true);
});

test("quality checks reject incomplete, long, generic, and unsupported claims", () => {
  assert.equal(isQualityThought("A calendar turns the future"), false);
  assert.equal(isQualityThought("Believe in yourself and follow your dreams every day, because everything happens for a reason."), false);
  assert.equal(isQualityThought("Scientists have proven that calendars change the speed of time for everyone."), false);
  assert.equal(isQualityThought("A thermostat and a thermostat are both tiny invisible gods that decide when the room changes."), false);
  assert.equal(isQualityThought("A calendar is a tool people use to keep track of days and weeks and months and years and appointments and holidays and birthdays and reminders and events that happen in the future and are scheduled by people using many different methods and systems."), false);
});
