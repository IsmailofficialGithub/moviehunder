import test from "node:test";
import assert from "node:assert/strict";
import { findDubs, languageTag } from "../lib/dubs.js";

const m = (name, slug, year) => ({ name, slug, subject_id: slug, year });
const langs = (list, cur) => findDubs(list, cur).map((d) => `${d.lang}:${d.slug}`);

test("language comes from the bracket tag only", () => {
  assert.equal(languageTag("Dangal[Hindi]"), "Hindi");
  assert.equal(languageTag("Movie (Tamil Dubbed)"), "Tamil");
  assert.equal(languageTag("English Vinglish"), "");
});

test("only the same title counts as another language", () => {
  const list = [m("Jawan 2", "j2", "2026-01-01"), m("Jawan", "j", "2023-09-07"), m("Jawan [Hindi]", "jh", "2023-09-07"), m("Jawan: Hayyoda (Tamil) | Song", "s", "2023-01-01")];
  assert.deepEqual(langs(list, { title: "Jawan", slug: "j" }), ["Hindi:jh"]);
  assert.deepEqual(langs(list, { title: "Jawan [Hindi]", slug: "jh" }), ["Original:j"]);
});

test("a different film with the same name is not the original", () => {
  const list = [m("Dangal[Hindi]", "dh", "2016-12-21"), m("Dangal", "other", "2018-11-16")];
  assert.deepEqual(langs(list, { title: "Dangal[Hindi]", slug: "dh" }), []);
});

test("series with season ranges match", () => {
  const list = [m("Money Heist S1-S5", "a", "2017-05-02"), m("Money Heist [Hindi] S1-S5", "b", "2017-05-02"), m("Money Heist [English] S1-S5", "c", "2021-01-01"), m("Money Heist: Korea - Joint Economic Area", "k", "2022-06-24")];
  assert.deepEqual(langs(list, { title: "Money Heist S1-S5", slug: "a" }), ["Hindi:b", "English:c"]);
});
