# 把两期腾讯文档导出的总表整理成 data/activities.json
# 第二期是累计总表，正文以第二期为准；第一期用来判断「第几期开始收录」。

from __future__ import annotations

import json
import re
from pathlib import Path

import openpyxl

SITE = Path(__file__).resolve().parents[1]
BULLETIN = SITE.parent
PERIOD1 = BULLETIN / "计算机学院相关近期科创活动总表第一期.xlsx"
PERIOD2 = BULLETIN / "第二期" / "计算机学院相关近期科创活动总表第二期.xlsx"
OUT = SITE / "data" / "activities.json"

TAG_MAP = {
    "竞赛": "科创竞赛",
    "科创竞赛": "科创竞赛",
    "企业招聘": "企业招聘",
    "考试": "考试认证",
    "考试认证": "考试认证",
    "科研招募": "科研招募",
    "讲座沙龙": "讲座沙龙",
    "社团活动": "社团活动",
    "志愿公益": "志愿公益",
    "大型志愿活动": "志愿公益",
    "日常活动": "日常活动",
    "评奖评优": "评奖评优",
}
STARS = {"一星": 1, "二星": 2, "三星": 3, "四星": 4, "五星": 5}
LABELS = (
    "活动名称",
    "主办方",
    "类型标签",
    "面向对象",
    "开始时间",
    "结束时间",
    "报名截止",
    "地点/线上链接",
    "报名方式/链接",
    "原文链接",
    "一句话亮点概括",
    "收集人",
    "重要程度",
)


def clean(value) -> str:
    if value is None:
        return ""
    if hasattr(value, "strftime"):
        return value.strftime("%Y-%m-%d")
    text = str(value).replace("\r\n", "\n").replace("\r", "\n")
    text = "\n".join(line.strip() for line in text.split("\n")).strip()
    text = re.sub(rf"^({'|'.join(map(re.escape, LABELS))})[:：]\s*", "", text)
    text = re.sub(r"^[：:\s]+", "", text)
    return text.strip()


def tags_of(cell: str) -> list[str]:
    found = []
    for part in re.split(r"[、,，/;；]", cell):
        name = TAG_MAP.get(part.strip(), part.strip())
        if name and name not in found:
            found.append(name)
    return found


def load_rows(path: Path) -> list[dict]:
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    header = [clean(c) for c in rows[0]]
    records = []
    for raw in rows[1:]:
        item = {header[i]: clean(raw[i] if i < len(raw) else "") for i in range(len(header))}
        if item.get("活动名称"):
            records.append(item)
    return records


def main() -> None:
    first_titles = {row["活动名称"] for row in load_rows(PERIOD1)}
    latest = load_rows(PERIOD2)
    fixes = []
    activities = []
    for index, row in enumerate(latest, start=1):
        title = row["活动名称"]
        activities.append(
            {
                "id": f"act-{index:02d}",
                "seq": index,
                "title": title,
                "organizer": row.get("主办方", ""),
                "tags": tags_of(row.get("类型标签", "")),
                "audience": row.get("面向对象", ""),
                "start": row.get("开始时间", ""),
                "end": row.get("结束时间", ""),
                "deadline": row.get("报名截止", ""),
                "place": row.get("地点/线上链接", ""),
                "signup": row.get("报名方式/链接", ""),
                "sourceUrl": row.get("原文链接", ""),
                "highlight": row.get("一句话亮点概括", ""),
                "collector": row.get("收集人", ""),
                "importance": STARS.get(row.get("重要程度", ""), 0),
                "sinceIssue": 1 if title in first_titles else 2,
                "archived": False,
            }
        )

    by_title = {item["title"]: item for item in activities}
    blood = by_title.get("南京大学计算机学院2026年校园无偿献血活动")
    party = by_title.get("计算机学院2026年迎新晚会工作人员招募")
    if blood and party and "彩排" in blood["highlight"] and not party["highlight"]:
        party["highlight"] = blood["highlight"]
        blood["highlight"] = ""
        fixes.append(
            "第二期总表里，「无偿献血」一行的亮点写的是迎新晚会彩排和正式演出，已改挂到「迎新晚会工作人员招募」。"
        )

    payload = {
        "title": "计算机学院相关近期科创活动总表",
        "org": "南京大学计算机学院学生会学术科创部",
        "importedOn": "2026-11-26",
        "source": "由第一期、第二期腾讯文档总表整理。第二期是累计总表，正文以第二期为准。",
        "fixes": fixes,
        "activities": activities,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(activities)} activities -> {OUT}")
    for item in activities:
        print(
            f"{item['seq']:02d} 第{item['sinceIssue']}期 {item['importance']}星 "
            f"{'/'.join(item['tags'])} {item['title']}"
        )
    for note in fixes:
        print("FIX", note)


if __name__ == "__main__":
    main()
