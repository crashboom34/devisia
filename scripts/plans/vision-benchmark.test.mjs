import test from 'node:test';
import assert from 'node:assert/strict';
import { corpus, score, estimate, fixture, compare, compareAstra } from './vision-benchmark.mjs';

test('strict budget, bounded jobs, identical documents and no automatic retry', () => {
  assert.equal(estimate(4), 240000);
  assert.equal(estimate(7), 420000);
  assert.throws(() => estimate(17));
  assert.throws(() => estimate(-1));
  assert.equal(corpus.length, 4);
  for (const sheet of corpus) {
    const file = fixture(sheet);
    assert.ok(file.length < 2_000_000);
    assert.ok(file.toString().startsWith('%PDF-'));
    assert.deepEqual(file, fixture(sheet));
    assert.ok(sheet.expected.length <= 6);
  }
});

test('one-to-one comparison detects duplicates, missing facts, wrong zones and ungrounded lengths', () => {
  const page = corpus[0];
  const facts = page.expected.map(([kind, text, x, y]) => ({
    kind, text, zone: [(x-12)/800, (y-20)/560, (x+80)/800, (y+15)/560],
  }));
  const perfect = score(page, facts);
  assert.equal(perfect.hits, facts.length);
  assert.equal(perfect.located, facts.length);
  assert.equal(perfect.falsePositives, 0);
  const errors = score(page, [facts[0], facts[0], {...facts[1], zone: [0,0,.01,.01]}]);
  assert.equal(errors.hits, 2);
  assert.equal(errors.located, 1);
  assert.equal(errors.falsePositives, 1);
  assert.equal(errors.missing, facts.length - 2);
  assert.throws(() => score(page, [{...facts[0],zone:[0,0,1.1,1]}]));
  const alt = score(corpus[1], [{kind:'dimension',text:'113.70 m',zone:[.1,.1,.2,.2]}]);
  assert.equal(alt.falsePositives,1);
  assert.equal(alt.hits,0);
});

test('never treats a truncated or unpriced response as success or approves repeat expenditure', () => {
  const row = {sheet:corpus[0].id, model:'gpt-6.1-terra', sha256:corpus[0].sha256,
    input:2500, output:700, reasoning:110, costMicros:8000, durationMs:2670,
    status:'incomplete', observations:[], documentType:'unknown'};
  assert.equal(compare([row])[0].score, null);
  assert.throws(() => compare([row, row]));
  for (const patch of [{costMicros:null},{costMicros:20001},{input:10001},{output:1501},
    {reasoning:701},{model:'unapproved'},{sha256:'other-file'},{durationMs:0}]) {
    assert.throws(() => compare([{...row,...patch}]));
  }
});

test('isolated offline Astra scores cannot extend or mix with the closed comparison', () => {
  const rows = corpus.map(({ id, sha256 }) => ({sheet:id, model:'gpt-6.3-astra', sha256,
    input:10000, output:1500, reasoning:110, costMicros:160000, durationMs:2670,
    status:'completed', observations:[], documentType:'unknown'}));
  assert.equal(compareAstra(rows).length,4);
  assert.throws(() => compare(rows));
  assert.throws(() => compareAstra([...rows, rows[0]]));
  assert.throws(() => compareAstra([rows[1], rows[1]]));
  for (const patch of [{costMicros:160001},{input:10001},{output:1501},{model:'gpt-6.2-sol'}]) {
    assert.throws(() => compareAstra([{...rows[0],...patch}]));
  }
  assert.equal(estimate(4),240000);
});
