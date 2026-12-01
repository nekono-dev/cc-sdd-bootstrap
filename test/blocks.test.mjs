import test from "node:test";
import assert from "node:assert/strict";
import { upsertBlock, GITIGNORE_MARKERS } from "../lib/blocks.mjs";

const markers = GITIGNORE_MARKERS;
const apply = (text, body, file = ".gitignore") => upsertBlock({ text, markers, beginLine: markers.begin, endLine: markers.end, body, file });

test("目印の区画を追加・更新できる", () => {
  const added = apply("# ignore\n", "*.tmp");
  assert.match(added.text, /# ignore\n\n# >>> cc-sdd-bootstrap\n\*\.tmp/);
  const updated = apply(added.text, "*.log");
  assert.match(updated.text, /\*\.log/);
  assert.ok(!updated.text.includes("*.tmp"));
});

test("区画の再適用・置き換えで外側と CRLF を保つ", () => {
  const prefix = "先頭\r\n";
  const suffix = "末尾\r\n";
  const once = apply(prefix + suffix, "本文").text;
  assert.ok(once.startsWith(prefix));
  assert.ok(once.includes(prefix + suffix));
  assert.ok(!/(^|[^\r])\n/.test(once));
  assert.equal(once.split(markers.begin).length - 1, 1);
  assert.equal(apply(once, "本文").text, once);
  const changed = apply(once, "変更後").text;
  assert.ok(changed.includes("変更後"));
  assert.ok(changed.startsWith(prefix));
  assert.ok(changed.includes(prefix + suffix));
});

test("区画の目印が片方だけ・逆順・複数組のときは MARKERS_BROKEN を対象名つきで返す", () => {
  const invalid = [
    markers.begin + "\n",
    markers.end + "\n",
    markers.end + "\n" + markers.begin + "\n",
    markers.begin + "\n" + markers.end + "\n" + markers.begin + "\n" + markers.end + "\n",
  ];
  for (const text of invalid) {
    const result = apply(text, "本文", ".gitignore");
    assert.equal(result.code, "MARKERS_BROKEN");
    assert.equal(result.file, ".gitignore");
    assert.ok(result.detail);
  }
});
