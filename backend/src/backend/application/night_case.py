"""V1.10. A save is a list of choices. Rebuild all unlocks on the server."""

import json
import random
from typing import Any

from backend.resources import resource_path

CASE: dict[str, Any] = json.loads(resource_path("night/case.json").read_text(encoding="utf-8"))
STEPS: dict[str, dict[str, Any]] = {a["id"]: a for a in CASE["D"]}
REVIEWS = {"echo", "verify"}

# First two questions test false premises against public facts. The others fill
# empty slots when there are fewer than two unlocked interview topics.
CHECKS = {
    4: (
        ("当晚是值班台先打给你的吗？", "report"),
        ("资料室的收发登记归你管吗？", "intro"),
        ("给值班台打报修电话的是你吗？", "report"),
        ("你在实验组平时负责什么？", "intro"),
    ),
    5: (
        ("不到五分钟就恢复供电了吧？", "duration"),
        ("过了九点半灯才重新亮起来吗？", "endTime"),
        ("今晚灯是几点灭的？", "startTime"),
        ("今晚由你负责恢复供电吗？", "restore"),
    ),
    6: (
        ("是同事先推门，你后来才赶到的吗？", "discovery"),
        ("陆所长让你在交班前就去取件吗？", "pickup"),
        ("推门见到所长时是几点？", "findTime"),
        ("从发现所长到报警隔了多久？", "alarm"),
    ),
    7: (
        ("你和陆所长是最近才认识的吗？", "years"),
        ("你跟陆所长一直只有工作上的往来吗？", "friend"),
        ("你平常怎么称呼陆所长？", "friend"),
        ("你在所里负责什么工作？", "intro"),
    ),
}


def _references(p: int, active: list[str], log: list[str]) -> list[str]:
    # Keep the list still while typing. A later scene takes precedence over
    # an older, optional conversation if both are available.
    steps = [STEPS[k] for k in active if STEPS[k]["p"] == p and "ask" in STEPS[k]]
    steps.sort(
        key=lambda s: (s["id"] in {"parting", "last"}, max(map(len, s["req"]))), reverse=True
    )
    sample = [s["ask"] for s in steps[:2]]
    sample.extend(q for q, _ in CHECKS[p][: 4 - len(sample)])
    random.Random(f"{p}-{'-'.join(log)}").shuffle(sample)
    return sample


def available(log: list[str]) -> list[str]:
    found = set(log)
    return [
        key
        for key, item in STEPS.items()
        if key not in found
        and not found.intersection(item.get("hide", []))
        and not (key == "evadeFight" and {"first", "break"} <= found)
        and any(found.issuperset(group) for group in item["req"])
    ]


def cross_checked(found: set[str]) -> bool:
    whereabouts = {"assistant", "phone"} <= found or {"first", "break"} <= found
    accounts = "diff" in found or ("reply" in found and bool({"sale", "checksale"} & found))
    power = "expert" in found or {"blame", "attendance"} <= found
    return sum([whereabouts, accounts, power]) >= 2


def replay(choices: list[str]) -> tuple[list[str], list[str]]:
    log: list[str] = []
    pending: list[str] = []
    for key in choices:
        if key in pending or key not in available(log):
            raise ValueError("无法按这个顺序调查，请刷新后重试。")
        if key in REVIEWS and not cross_checked(set(log)):
            pending.append(key)
            continue
        log.append(key)
        if pending and cross_checked(set(log)):
            log.extend(pending)
            pending.clear()
    return log, pending


def project(choices: list[str]) -> dict[str, Any]:
    log, pending = replay(choices)
    active = [key for key in available(log) if key not in pending]
    actions = []
    for key, step in STEPS.items():
        item = {k: step[k] for k in ("id", "p", "c")}
        if key in log:
            item.update(step)
        elif key in active or key in pending:
            item["name"] = step["name"]
            if key == "chat" and key in active:
                # The phone needs the messages before the player earns the case note.
                item["preview"] = step["lines"]
            if "ask" in step:
                item["ask"] = step["ask"]
        actions.append(item)
    return {
        "log": log,
        "queue": pending,
        "active": active,
        "references": {p: _references(p, active, log) for p in CHECKS},
        "D": actions,
        **{k: CASE[k] for k in ("batch", "P", "C", "INIT", "SAY", "BIO", "questions")},
        "reply": CASE["reply"] if "last" in log else [],
    }


def grade(log: list[str], answers: list[int], proof: list[list[int]]) -> dict[str, Any]:
    found = set(log)
    criteria = [
        (
            {"assistant", "first", "break"},
            1,
            {11},
            "先把谁到过办公室、谁能证明他离开这两件事查清。",
        ),
        ({"money", "chat"}, 2, {8, 12}, "看看钱是谁收的，再看看陆衡把期限定在了哪一天。"),
        ({"verify"}, 0, {10}, "去配电值班室问问，当天下午那趟来访是谁安排的。"),
        (
            {"phone", "echo", "parting"},
            1,
            {11, 13},
            "分别问清通话结束前发生了什么、离开办公室前说过什么。",
        ),
    ]
    # Never reveal whether a suspect is correct until the case is substantiated.
    for i, (needed, answer, cards, message) in enumerate(criteria):
        if not needed <= found or set(proof[i]) != cards or (i > 0 and answers[i] != answer):
            return {"tier": 1, "message": message}
    if answers[0] != criteria[0][1]:
        return {
            "tier": 0,
            "message": "再核对一下这个人在停电期间的去向。隐瞒的事，真的和命案有关吗？",
        }
    extra = [
        ({"reply", "linend", "job", "enter"}, 2, "林澄"),
        ({"relief", "guard"}, 1, "周启"),
        ({"split", "xuend", "first"}, 0, "许岚"),
    ]
    missing = [
        name
        for i, (required, value, name) in enumerate(extra)
        if not required <= found or answers[i + 4] != value
    ]
    if missing:
        tier = 2
        note = "主案已经查清。还可以再问问" + "、".join(missing) + "，把他们的隐情和去向查清。"
    elif not {"refute", "out", "pressure"} <= found:
        tier = 3
        note = "三个人的隐情都查清了。带着来访、收款和来电记录，再当面问沈砚一次。"
    else:
        tier = 4
        note = "你还原了停电的前因后果，也让每一个人有机会解释自己的选择。"
    return {"tier": tier, "message": note, "finding": CASE["finding"], "ending": CASE["ending"]}
