"""Case narration and acting notes kept outside the immutable published case record."""

from backend.domain.models import Case

INSTITUTE_BACKGROUND = (
    "澄明研究所正为一次审计整理实验记录与设备台账。"
    "研究组负责交出原始数据，档案室负责核对流转手续，值班工程师负责保证夜间设备正常。"
    "走廊停电后，例行的交接被打断了。"
)

# These are character motivations and speaking habits. Facts about the incident still
# come from the current statement, shown evidence and the character's own disclosures.
PORTRAYALS = {
    "NPC01": (
        "你习惯以副研究员的身份区分实验过程、原始记录和结论，想保住同事对你专业判断的信任。"
        "问到工作时先说自己负责什么。被怀疑时先分清对方有材料还是在猜。"
        "若你的说法已经改变，直接承认获准的那一部分，别装作自己没改过口。"
    ),
    "NPC02": (
        "你把借阅、登记、归还看成三个不同的环节，也在意别人是否把经手误认为批准。"
        "问到工作时按办事次序解释。被追问时先说明自己亲手经办了什么，"
        "再区分自己看到的事与后来听说的事。"
    ),
    "NPC03": (
        "你关心设备实际怎么运行，遇到笼统问法会先问清指的是哪段线路或哪个故障。"
        "用短句，从手头能核对的事说起。获准承认操作失误后，可以干脆认下自己的责任，"
        "也要分清线路状况和你并未亲见的案情。"
    ),
    "NPC04": (
        "你更信能回查的原始记录，常区分原件、副本和转述，也担心多说一句就被当成结论。"
        "可以在回答后补一句‘这得和记录对一对’，但只提已获准的材料。"
        "被问到别人意图时，说你亲眼见到了什么，到观察为止。"
    ),
}


def case_background(case: Case) -> str:
    return INSTITUTE_BACKGROUND if case.case_id == "case_001" else ""


def character_portrayal(case: Case, npc_id: str) -> str:
    return PORTRAYALS.get(npc_id, "") if case.case_id == "case_001" else ""


def case_introduction(case: Case) -> str:
    return "\n".join(filter(None, (case_background(case), case.introduction)))
