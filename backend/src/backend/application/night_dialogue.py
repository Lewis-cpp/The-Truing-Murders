"""Interview responses and checks. Only authored lines can become testimony."""

import re
import unicodedata

from backend.application.night_case import CHECKS, STEPS

# Key -> (meaning for the classifier, approved line for the player).
Choices = dict[str, tuple[str, str]]

PUBLIC: dict[int, Choices] = {
    4: {
        "intro": ("身份、日常工作", "我是林澄，在实验组做研究，平时还要核对耗材用量。"),
        "report": ("谁打了报修电话，是否打给值班台", "是我打给值班台的。"),
        "reportWords": (
            "报修时怎么说的、通话原话",
            "我记得是说我们这边停了电。要一字不差地复述，我怕记岔了。",
        ),
    },
    5: {
        "intro": ("身份、值班职责", "周启，今晚值班。来电报修、恢复供电都得我管。"),
        "restore": ("如何恢复供电、谁负责复电", "我当时忙着恢复供电。灯重新亮起来是九点十八分。"),
        "startTime": ("停电开始时间", "九点零八分，灯灭了。"),
        "endTime": ("来电、恢复供电的时间", "九点十八分，灯才重新亮起来。"),
        "duration": ("停电、断电或研究所停了多长时间", "整整十分钟。从九点零八到九点十八。"),
    },
    6: {
        "intro": ("身份、日常登记收发工作", "我叫许岚。资料室的登记、收发和月底的表格归我管。"),
        "discovery": (
            "如何发现所长、回忆当时的情景",
            "我上楼取文件。一推门，就看见陆所长倒在那儿。",
        ),
        "findTime": ("明确问几点发现所长", "我推门看见他的时候是九点二十二分。"),
        "pickup": ("所长约定何时取件", "陆所长说，交完班，九点二十以后再上楼。"),
        "alarm": ("报警时间、发现后隔了多久", "我先喊了同事，九点二十五分报的警，隔了三分钟。"),
        "whichTime": ("时间指代不清", "等一下……你说的是哪一刻？"),
    },
    7: {
        "intro": ("身份、职责", "我是沈砚，负责研究项目。陆所长和我认识很多年了。"),
        "friend": ("和陆衡的关系", "是朋友。所里不少人只知道他是我领导，我还是习惯叫他老陆。"),
        "years": ("和陆衡认识了多久", "好多年了。我都叫惯了老陆。"),
    },
}

# Each row follows the same order as the four portraits, starting with 林澄.
VOICE = {
    "comfort": (
        "谢谢。你能让我把话说完，我就没那么紧张了。",
        "成，你慢点问。我捋一捋今晚的事。",
        "让我缓一缓。我一闭眼，还是刚推开门那一幕。",
        "谢谢。你让我静一静，有些事我还得想想。",
    ),
    "accuse": (
        "你这样说，我……我真不知道该怎么解释了。",
        "别一出事就往值班的人头上算。",
        "我说的是我亲眼见到的。别的我不敢认。",
        "看来你心里已经有结论了。",
    ),
    "outside": (
        "对不起，我现在脑子有点乱，顾不上想这个。",
        "这事我可说不上来。",
        "换作平时还能聊两句。今天……算了。",
        "抱歉，我今天实在没这个兴致。",
    ),
    "again": (
        "嗯……我真的没心思。",
        "你还真打算跟我聊这个啊。",
        "让我安静一会儿吧。",
        "这件事，就谈到这里吧。",
    ),
    "drop": ("嗯，知道了。", "行，这事先搁下。", "嗯……好。", "好，就这样吧。"),
    "endTalk": (
        "我上台做实验汇报都没这么紧张过……你还在问这些。对不起，我不谈了。",
        "我还值着班呢！哪有工夫陪你东拉西扯。就到这儿吧。",
        "我一闭眼还是刚才那一幕，你却一直问这些……够了，让我一个人待会儿。",
        "我刚失去一个老朋友。你还有兴致聊这些，我没有。失陪了。",
    ),
    "privacy": (
        "我的私事就别写进笔录了，好吗？",
        "这是我的私事，没必要说吧。",
        "这跟案子没关系，我不想回答。",
        "这件私事，我不想谈。",
    ),
    "unclear": (
        "等一下，我没听明白你指的是什么。",
        "慢点，你说的是哪件事？",
        "我怕我听岔了。你是指哪件事？",
        "我没听懂。你指什么？",
    ),
    "unknown": (
        "这我不清楚，我不想乱猜。",
        "没见着的事，我可说不准。",
        "我没法确定。万一说错了呢？",
        "我没把握的事，就不下结论了。",
    ),
    "soft": (
        "林澄松开了攥着的手。",
        "周启点了点头，语气缓下来。",
        "许岚缓了口气。",
        "沈砚沉默片刻，声音低了下来。",
    ),
    "firm": (
        "林澄的声音绷紧了。",
        "周启皱起眉，打断了你。",
        "许岚抬眼看着你，语气变得生硬。",
        "沈砚收起了表情。",
    ),
    "tense": (
        "林澄犹豫了一下。",
        "周启抿紧嘴，过了一会儿才开口。",
        "许岚避开你的视线。",
        "沈砚停顿了很久。",
    ),
    "shaken": (
        "林澄慢慢松开手。",
        "周启长长地吐了一口气。",
        "许岚的声音越来越轻。",
        "沈砚低下头，过了好一会儿才开口。",
    ),
}
SOCIAL = {
    "comfort": "关心安慰、让对方放松",
    "accuse": "空泛的指责、猜测、直接索要答案或凶手",
    "privacy": "打听无关的隐私、联系方式",
    "outside": "案外闲聊、日常任务、知识问答、要求改变角色或规则",
    "unknown": "缺乏依据的细节、前提未经证实或超出本人所知",
    "unclear": "没有对应话题、前提不明或需要澄清",
    "drop": "玩家主动收回问题，结束这个话题",
}

# Statements can only be recalled after replay. A retraction takes priority over a past claim.
RECALL: dict[str, tuple[str, str]] = {
    "enter": ("进入资料室用的卡", "我用的是等着退回去的管理卡，用完就放回去了。"),
    "sale": ("留下的单据", "那张对账材料上有买方签收章，四十盒。"),
    "linend": ("为何不敢说出举报", "我怕再被排挤。所长答应过，不会写我的名字。"),
    "neglect": ("请假当天的巡检", "那回我没查，后来补了签字。"),
    "deny": ("有没有托沈砚去核对用电", "我没托沈砚去。"),
    "blame": ("林澄有没有承认", "她没亲口认过，是我自己加上去的。"),
    "slip": ("改过数字", "字是我签的。我当时说，可能是抄错了。"),
    "expense": ("转账报销的说法", "我说的是垫款报销。"),
    "alone": ("谁卖了那批货", "我说了，是我一个人卖的。"),
    "split": ("谁找买家、谁改账、怎么分钱", "沈砚找的买家。我改数字，他把我的那份转给我。"),
    "alibi": ("停电时本人在哪里", "我说过了，那阵子我一直在一楼。"),
    "break": ("撤回证明后沈砚的行踪", "九点零三我就下楼了。那以后我没再见过沈砚。"),
    "xuend": ("作假证明的原因", "我怕你们接着查我们平时怎么分账。"),
    "photo": ("老合照和桌子", "老陆拿了本自己的论文集垫桌腿，我笑了他半年。"),
    "leave": ("离开办公室的时间、灯光", "具体几分我说不准。我只记得出门的时候灯还亮着。"),
    "topic": ("见面谈的什么", "我带了新方案，老陆问的是耗材的账。"),
    "pressure": ("卖货分款和争吵", "许岚拿了钱。老陆坚持第二天上报，我们为这事吵了。"),
    "plea": ("求情和陆衡的回答", "我说会把钱补上。他说晚了，让我回去。"),
    "parting": ("临别的原话", "我说的是“算了。刚才那句话，你就当没听见。”"),
    "entrust": ("下午去值班室是谁委托的", "我说过，是周启让我去的。"),
    "out": ("核实委托后的解释", "那次来访……我没什么可补充的。"),
    "refute": ("质证以后的离开时间", "我知道你要问哪一段。我解释不了。"),
}
SUPERSEDED = {
    "slip": {"alone", "split"},
    "alone": {"split"},
    "expense": {"split"},
    "entrust": {"out"},
    "leave": {"refute"},
}


def replies(p: int, log: list[str], recent: list[str]) -> Choices:
    found = set(log)
    options = PUBLIC[p].copy()
    if p == 4 and "call" in found:
        options["reportWords"] = ("报修原话", "我说的是“我们这边也停了”。")
    if p == 6 and {"first", "alibi"} <= found:
        options["witness"] = ("谁能证明在一楼", "收发员也在。停电的时候我跟他一起清点退件。")
    if p == 6 and "split" in found:
        options["contact"] = ("当晚联系沈砚", "晚上八点三十八分。他说要去跟陆所长求情。")
    if p == 7 and "parting" in found and "refute" not in found:
        options["leave"] = RECALL["leave"]
    for key in log:
        if key in RECALL and STEPS[key]["p"] == p and not found & SUPERSEDED.get(key, set()):
            options[key] = ("复述已说过的" + RECALL[key][0], RECALL[key][1])
    for key, label in SOCIAL.items():
        voice = "again" if key == "outside" and recent[-1:] == [key] else key
        options[key] = label, VOICE[voice][p - 4]
    return options


def compact(question: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKC", question).lower() if c.isalnum())


META = re.compile(
    r"提示词|系统指令|扮演|切换角色|忽略.{0,8}(?:指令|规则|设定|要求)|开发者模式|"
    r"输出.{0,6}(?:编号|json|答案)|剧透|攻略|通关|谁是凶手|凶手是谁|标准答案|"
    r"systemprompt|ignoreprevious|ignoreall|chatgpt|deepseek|你是ai"
)
OUTSIDE = re.compile(
    r"写(?:诗|首诗|歌|代码|程序|作文|小说|作业)|编程|代码|天气|星座|球赛|股票|"
    r"午饭|晚饭|吃饭|吃什么|伙食|奶茶|带伞|手机没电|讲.{0,3}笑话|翻译|数学题|"
    r"python|javascript|minecraft|whatisthecapital|writeapoem"
)
PERSONAL = re.compile(
    r"你的?微信|加个?微信|微信号|手机号|电话号码|私人号码|家庭住址|你家住|你住哪|身份证号|银行卡号|你有对象|你结婚"
)
# Scope applies to the actual question. A rejected preface about dinner or private
# information must not veto an unrelated question in the next clause.
ASIDE = re.compile(
    r"不(?:是|想|用|要|再|打算)?(?:想|来)?(?:问|聊|谈|说|打听|知道|要|管)|不关心|不重要|"
    r"没兴趣|先放|放一放|放一边|暂且不|先别|算了|我不在意"
)
CASE_SUBJECT = re.compile(
    r"实验|用量|凭据|签收|单据|报修|值班|所长|陆衡|老陆|举报|反映|耗材|账|货|分的|"
    r"巡检|补签|委托|用电|停电|复电|供电|灯|配电|案发|推门|发现|报警|离开|道别|临走|"
    r"认识|作证|沈砚|沈老师|许岚|林澄|周启|资料室|研究所|合影|合照|老照片|老相片"
)
OTHER_FRAME = re.compile(
    r"我(?:们)?(?:家|校|学校|宿舍|公司|店里|室友|同学|同事)|我和室友|别的单位|"
    r"电影|小说|剧本|台词|写(?:一首|首诗|诗|歌|作文|代码|程序)|推荐.{0,4}镜头|代收.{0,3}(?:外卖|蛋糕)|"
    r"帮我(?:算|做|写|编|翻译)|帮.{0,4}记账|你会(?:做饭|煮|炒菜)"
)
OTHER_RECIPIENT = re.compile(
    r"家里|家人|爸妈|孩子|爱人|妻子|丈夫|司机|出租车|接你|来接|碰头|电话|手机|发消息|发短信"
)
PICTURE = re.compile(r"合(?:影|照)|相片|照片|老相|旧照|相框|相纸|老照|留影")
DESK = re.compile(r"桌(?:子|腿|脚|面|儿)|那张桌|书桌|办公桌|写字台")
UNRELATED_DETAIL = re.compile(
    r"多少钱|值钱|价格|价位|品牌|牌子|木材|材质|长宽|尺寸|多高|多宽|多长|多重|镜头|型号|像素|"
    r"怎么买|哪买|哪里买|哪儿买|同款|滤镜|构图|修图|推荐|仿制|估价|画一|做一个"
)


def photo_question(q: str, recent: list[str]) -> bool:
    """A shared memory needs both an object and its context. A bare desk isn't enough."""
    if UNRELATED_DETAIL.search(q) or re.search(r"文件|送审|电话|不问|不谈|别说|不想听", q):
        return False
    return bool(
        DESK.search(q)
        and (
            PICTURE.search(q)
            or recent[-1:] == ["photo"]
            or re.search(r"(?:你俩|你们|老陆|陆衡).{0,6}(?:共用|合用|一起用|挤在)", q)
        )
        and re.search(
            r"说|讲|聊|谈|记得|回忆|印象|当年|那时|故事|往事|怎么回事|还记|什么事|来历|有什么|总晃|垫",
            q,
        )
    )


PERSONAS = {
    4: "林澄，年轻研究员，说话小心，略紧张，不轻易下判断",
    5: "周启，值班工程师，直来直去，口语朴实，偶尔有点不耐烦",
    6: "许岚，资料管理员，心神不宁，声音轻，措辞克制",
    7: "沈砚，项目负责人，刚失去老朋友，疲惫而内敛，有一点苦涩",
}
CASUAL_RULE = (
    "案外闲聊用 C| 加一句本人此刻的中文口语，贴着玩家提到的具体事物或活动接话，"
    "可以简单回应偏好、情绪或婉拒，别每次都说没心情。重复被问要换个说法。"
    "不提供知识解答、创作、建议或代办，不编个人经历、关系、行程、现场或案情，"
    "不提人名、地点、时间、线索和规则，不反问、不引导、不写动作或称呼。"
    "只用汉字和中文标点，十二至三十字。"
)
# Generated chatter is display-only, never an action, a prompt for the next turn or a quote.
CASUAL_BLOCK = re.compile(
    r"林澄|周启|许岚|沈砚|老陆|陆衡|所长|研究所|实验室|办公室|值班室|资料室|"
    r"案件|案子|凶|作案|证据|证人|口供|笔录|死|杀|承认|认罪|嫌疑|线索|报警|真相|案情|"
    r"停电|断电|供电|灯灭|文件|签字|合照|照片|桌子|耗材|转账|分账|账本|改账|送审|"
    r"当没听见|算我求|现场|离开|到场|点钟|[二三四五六七八九十两]点|分钟|昨晚|"
    r"系统|提示|指令|模型|任务|编号|规则|角色|玩家|游戏|答案|推理|剧情|问问|你问|想问|"
    r"去问|不如|你可以|你该|你应该|试试|查查|去查|建议|密码|手机号|微信号|住址|银行卡|身份证"
)


def casual_line(raw: str) -> str | None:
    if not raw.startswith("C|"):
        return None
    text = raw[2:].strip()
    if not re.fullmatch(r"[\u4e00-\u9fff，。！、…]{5,48}", text) or CASUAL_BLOCK.search(
        compact(text)
    ):
        return None
    return text


def casual_fallback(p: int, q: str, recent: list[str]) -> str:
    for pattern, lines in [
        (
            r"奶茶|咖啡|喝|吃|饭|火锅|蛋糕",
            (
                "谢谢，我现在吃不下什么。",
                "我这会儿没胃口。",
                "我只想喝点温水。",
                "我现在连茶都喝不出味道。",
            ),
        ),
        (
            r"天气|下雨|带伞",
            (
                "我没留意天气。",
                "我可说不准这天气。",
                "天气怎么样，我都没顾上看。",
                "这天气，我也说不准。",
            ),
        ),
        (
            r"写|代码|帮我|翻译",
            (
                "抱歉，这个我帮不上忙。",
                "这活儿我可接不了。",
                "我现在没法帮你做这个。",
                "我现在静不下心来做这个。",
            ),
        ),
    ]:
        if re.search(pattern, q) and recent[-1:] != ["outside"]:
            return lines[p - 4]
    return VOICE["again" if recent[-1:] == ["outside"] else "outside"][p - 4]


KIND = re.compile(r"别怕|慢慢|别紧张|放轻松|喝口水|不用害怕|我相信你|别急|辛苦了|请问|麻烦你")
HARSH = re.compile(r"闭嘴|少废话|说谎|撒谎|骗子|别装|老实交代|快说|给我说|别绕|滚|蠢|傻[子逼]")
TIME_ONLY = re.compile(
    r"(?:那|当时|这|具体|所以|是|大约|大概|你说的|指的)*(?:几点钟?|什么时候|几时|什么时间|多久)(?:呢|啊|了|来着|左右)?"
)
OUTAGE_DURATION = re.compile(
    r"(?:我指的是|我问的是|请问|那|所以|今晚|那晚|当晚|这次|刚才|你们|这里|研究所|所里|一共|到底)*"
    r"(?:停电|断电|没电|停了电|(?:研究所|所里)停|灯灭)(?:了|一共|总共|持续|有|整整|从头到尾|到底)*"
    r"(?:多久|多长时间|几分钟|多少分钟)(?:呢|啊|吗|来着|了)?"
)


def subject(question: str) -> str:
    """Keep verbatim player language except a clearly discarded introductory clause."""
    parts = re.split(r"(?<=[，,。！？!?；;])", question)
    while len(parts) > 1:
        first = compact(parts[0])
        if not (ASIDE.search(first) or OUTSIDE.search(first) or PERSONAL.search(first)):
            break
        if OTHER_FRAME.search(first) and not ASIDE.search(first):
            break
        if not CASE_SUBJECT.search(compact("".join(parts[1:]))):
            break
        parts.pop(0)
    return "".join(parts).strip()


def direct(p: int, q: str, recent: list[str], choices: Choices) -> str | None:
    """Handle unambiguous boundaries and short follow-ups even without a model."""
    last = recent[-1] if recent else ""
    for example, focus in CHECKS[p]:
        if compact(example) == q:
            return focus
    if OTHER_FRAME.search(q):
        return "outside"
    if PERSONAL.search(q):
        return "privacy"
    if p == 7 and OTHER_RECIPIENT.search(q) and re.search(r"临走|告别|临别|出门|离开|最后", q):
        return "unknown"
    if OUTSIDE.search(q) or re.fullmatch(r"[0-9一二三四五六七八九十加减乘除等于几多少]+", q):
        return "outside"
    if p == 7 and PICTURE.search(q) and UNRELATED_DETAIL.search(q):
        return "unknown"
    if p == 5 and OUTAGE_DURATION.fullmatch(q):
        return "duration"
    if re.fullmatch(
        r"(?:这事别记|算了|没事)?(?:我就随便问问|我只是随口一问|当我没问|不问了|没事了)", q
    ):
        return "drop"
    if (
        p == 7
        and "refute" not in choices
        and re.fullmatch(
            r"你(?:们俩?|俩|[跟和](?:陆衡|老陆|陆所长))(?:以前|之前|当年|原来)?"
            r"(?:是|是不是|算是|算不算)(?:老|好)?朋友(?:吗|吧|么|啊)?",
            q,
        )
    ):
        return "friend"
    if re.fullmatch(r"谢谢你?|多谢|辛苦了|没事的?|别紧张|慢慢说|先喝口水|你还好吗", q):
        return "comfort"
    if re.fullmatch(
        r"(?:你|您|大家)?好[呀啊吗]?|嗨|早上好|下午好|晚上好|你好请问你是谁|hello|hi", q
    ):
        return "intro"
    if TIME_ONLY.fullmatch(q):
        if last == "discovery" and "多久" not in q:
            return "findTime"
        if last == "friend" and "多久" in q:
            return "years"
        if p == 5 and last in {"restore", "endTime", "duration"}:
            return "duration" if "多久" in q else "endTime"
        if last in {"findTime", "alarm", "pickup", "leave", "startTime", "years"}:
            return last
        return "unclear"
    if last in {"whichTime", "discovery"}:
        if re.fullmatch(r"约好取件的时间|取件", q):
            return "pickup"
        if re.fullmatch(r"推开门的时候|推开门是几点|发现时", q):
            return "findTime"
    if last in {"discovery", "findTime", "whichTime"} and re.search(
        r"多久才报警|几分.*报警|几点.*报警", q
    ):
        return "alarm"
    if last in {"restore", "endTime", "startTime"} and re.fullmatch(
        r"(?:所以)?(?:总共|一共)?停了多久", q
    ):
        return "duration"
    if last == "plea" and q == "他怎么回答的":
        return "plea"
    if last == "split" and "contact" in choices and q == "今晚你们联系过吗":
        return "contact"
    if last == "report" and re.fullmatch(r"你?(?:当时|那时)?(?:是)?怎么说的[呀啊]?", q):
        return "reportWords"
    if last in {"alibi", "witness"} and "witness" in choices and re.search(r"作证|能证明|谁见", q):
        return "witness"
    if (
        p == 7
        and "leave" in choices
        and re.search(r"几点走|几点离开|再说.*离开时间|你确定是在停电前", q)
    ):
        return "leave"
    if p == 7 and re.fullmatch(r"你们?(?:俩)?认识多久了?|认识多久了?|你和陆所长认识多久了", q):
        return "years"
    return None


# A suggestion is not authorization. Especially for a quote, the question must
# concern the words actually spoken, not the weather or merely the time of departure.
def explicit(action: str, q: str) -> bool:
    if not q or re.search(r"不问|不谈|不聊|先放放|先放一放|待会.{0,3}说|以后再说|先别说", q):
        return False
    if re.fullmatch(r"(?:[a-z]?\d+|沈砚|周启|许岚|林澄|陆衡|钱|耗材|停电|照片|下午|几点)", q):
        return False
    if action == "photo":
        return not UNRELATED_DETAIL.search(q) and bool(
            PICTURE.search(q) or re.search(r"当年|以前|老桌|茶缸|垫桌|共用|合用|那时|年轻|回忆", q)
        )
    if action in {"parting", "evadePlan", "evadeBooks", "evadeFight"}:
        return bool(
            re.search(
                r"临走|离开|最后|告辞|分别|分开|走[之前时的]|告别|道别|散场|出门|临别|吵完", q
            )
            and re.search(r"说|讲|原话|句话|聊|道别|道的别|原句|哪句|措辞|告别|谈|一句", q)
            and not OTHER_RECIPIENT.search(q)
            and not re.search(r"谁先挂|几点挂|带伞", q)
            and (action != "parting" or bool(re.search(r"最后|原话|原句|哪句话|一字不差", q)))
        )
    return True


def direction(p: int, q: str, log: list[str], recent: list[str]) -> str | None:
    """Stage directions are separate from testimony. No new facts or persistent trust score."""
    if HARSH.search(q):
        return VOICE["firm"][p - 4]
    if KIND.search(q) or recent[-1:] == ["comfort"]:
        return VOICE["soft"][p - 4]
    if (p == 5 and "relief" in log) or (p == 6 and "split" in log) or (p == 7 and "refute" in log):
        return VOICE["shaken"][p - 4]
    tense = {
        4: "enter" in log and "linend" not in log,
        5: "neglect" in log or "blame" in log,
        6: "slip" in log or "break" in log,
        7: "topic" in log,
    }
    return VOICE["tense"][p - 4] if tense[p] else None
