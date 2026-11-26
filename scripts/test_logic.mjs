import { readFileSync } from "node:fs";
import { classify, extractDates, parseDeadline, validateActivity } from "../js/logic.js";

const today = "2026-11-26";
const data = JSON.parse(readFileSync(new URL("../data/activities.json", import.meta.url), "utf8"));
const byTitle = (part) => data.activities.find((item) => item.title.includes(part));

const expected = [
  ["职业规划", "done"],
  ["Jump Trading", "done"],
  ["宇树", "done"],
  ["四、六级", "scheduled"],
  ["韬", "scheduled"],
  ["蓝桥杯", "open"],
  ["创新训练计划", "scheduled"],
  ["第44次CCF计算机软件能力认证（CSP）", "soon"],
  ["无偿献血", "done"],
  ["志愿者招募", "soon"],
  ["校园苏州日", "done"],
  ["Optiver", "soon"],
  ["苏创助跑", "done"],
  ["迎新晚会", "soon"],
  ["南星梦想", "scheduled"],
  ["AI赋能科研", "done"],
  ["招聘双选会", "done"],
  ["硕博连读", "soon"],
  ["具身智能", "done"],
  ["见“人”见“智”", "done"],
  ["香港中文大学", "done"],
  ["字节校园", "done"],
  ["南京大学考点", "soon"],
  ["成果填报", "open"],
];

let failed = 0;
for (const [part, bucket] of expected) {
  const item = byTitle(part);
  if (!item) {
    failed += 1;
    console.error("MISSING", part);
    continue;
  }
  const info = classify(item, today);
  const ok = info.bucket === bucket;
  if (!ok) failed += 1;
  console.log(`${ok ? "ok" : "FAIL"} ${info.bucket.padEnd(10)} ${info.pill.padEnd(12)} rail=${info.rail ? "Y" : "n"}  ${item.title}`);
}

const blood = byTitle("无偿献血");
const party = byTitle("迎新晚会");
if (blood.highlight) {
  failed += 1;
  console.error("FAIL blood highlight should be empty");
}
if (!party.highlight.includes("彩排")) {
  failed += 1;
  console.error("FAIL party highlight missing 彩排");
}

const dates = extractDates("口试 2026年11月21日-22日；笔试 2026年12月12日", today);
if (!dates.includes("2026-11-21") || !dates.includes("2026-12-12")) {
  failed += 1;
  console.error("FAIL cet dates", dates);
}

const vague = extractDates("国赛阶段约为2026年11月底，12月初", today);
if (!vague.includes("2026-11-28") || !vague.includes("2026-12-10")) {
  failed += 1;
  console.error("FAIL vague dates", vague);
}

const optiver = parseDeadline("未给出具体截止日期，建议尽快申请", today);
if (optiver.kind !== "unknown" || !optiver.soonish) {
  failed += 1;
  console.error("FAIL optiver deadline", optiver);
}

const errors = validateActivity({ title: "a", tags: [], audience: "", deadline: "", collector: "", importance: 0, signup: "", sourceUrl: "" });
if (!errors.title || !errors.tags || !errors.deadline || !errors.signup) {
  failed += 1;
  console.error("FAIL validate", errors);
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall checks passed");
