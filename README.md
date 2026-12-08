# The Truing Murders

基于多智能体与状态机的交互式 AI 探案推理解谜平台。
程序负责游戏流程、证据规则和结案判定，LLM 负责授权范围内的角色表达。

## 当前状态

v1.0 的规格实现与本地自动化验收已完成，包含全案玩法、关系图与时间线、部署配置、
响应式布局和可访问性。main 仅保留程序、测试、必要配置和本 README；
开发计划、规格与交付记录可从 Git 历史和已有版本标签查看。
真实模型通关与评测、玩家试用和案件预期的真人复核尚未完成。

v2.0 网页端采用单一 AVG 舞台：
暗色主题、侧边侦探卷宗抽屉、序章、雨声与音效，以及第一人称 3D 漫游研究所楼层
（见[网页版操作](#网页版操作)）。后端规则、接口与存档协议不变，3D 只是同一套 API 的新前端。

四个可审讯角色共用同一套模型生成：各自的知识、历史、秘密和承认状态互相隔离，
长对话、切换角色和重开都不会污染事实；每人的记忆按"授权段"推进——说法、可说知识或出示材料
变化时，旧段历史退出模型上下文，承认等核心事实每轮由授权内容重建。额度用尽后自动转为固定回复
（页面提示），调查与结案照常，**不触发任何承认也能得 100 分**。生成默认关闭
（`LLM_ENABLED=false`），关闭时与 v0.3 的固定模式完全一致；规则与判定始终是固定内容，
模型输出经服务端检查，没有任何写状态的入口。进度保存在 PostgreSQL，每次操作在一个事务内提交，
数据库失败时页面不会显示保存成功。待定回复由页面每 1.5 秒轮询，失败降级为固定回复并提示，
玩家可显式重试（至多两次）。
模型配置见下文[启用模型](#启用模型)。

审讯规则与 v0.2 切片一致：追问预设话题记为未核验证词，可以用证词和证据指出矛盾；
出示与当前谎言层无关的材料或指错矛盾会让角色更戒备，连续两次后角色回避，直到结束审讯。
同一人物的多层谎言按链推进：击破下一层之前必须先承认上一层；界面不显示压力和信任数值。
无谎言链的角色（林澄）对任何出示都按无关处理。指控草稿可在指控阶段保存，
退出后保留，正式提交时被本次内容替换并冻结。

v0.2 的案件切片已退役：`slice.json` 从仓库删除，
已发布的 `2-slice` 版本行与旧存档保留在数据库中但不可继续（`SAVE_VERSION_UNSUPPORTED`）。
离线命令行现在直接游玩全案（进度只在内存，不需要数据库）。
可执行配置为 [全案案件文件](backend/assets/cases/case_001/v1/case.json)（人工预期，待真人审阅）。

网页链路：Vue 页面 → Vite 同源代理 → FastAPI `/api/v1` → PostgreSQL 18。

仓库分为两个独立子项目：`backend/`（Python、FastAPI、数据库）和 `frontend/`（Vue、Vite）。
各自带依赖、锁文件和命令，以下命令均在对应子目录内执行。

## 试玩网页版

需要 Docker、Python 3.12（uv）和 Node.js 24。数据库与后端在终端一，前端在终端二；
首次安装的细节见[开发环境](#开发环境)。

```bash
git clone https://github.com/Lewis-cpp/The-Truing-Murders.git
cd The-Truing-Murders
git switch feat/player-experience   # 本分支的片头、背包和角色对话改进

# 终端一
cd backend
cp .env.example .env
uv sync --locked
docker compose up -d --wait
uv run alembic upgrade head
uv run python -m backend.import_case assets/cases/case_001/v1/case.json
uv run python -m backend.import_case assets/cases/case_002/v1/case.json
uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir src/backend

# 终端二
cd frontend
npm ci
npm run dev
```

打开 [http://127.0.0.1:5173](http://127.0.0.1:5173)。第一次打开会播放可跳过的片头，然后进入案件目录；有存档时可选择「继续调查」。默认是固定回复模式，不需要模型密钥；
要体验模型演绎见[启用模型](#启用模型)。不想装 Docker 和 Node.js 时用下面的命令行版。

### 网页版操作

| 按键 | 作用 |
| --- | --- |
| 点击画面 | 进入第一人称（锁定鼠标）；`Esc` 释放后仍可拖拽环顾、单击交互 |
| `W` `A` `S` `D` / `Shift` | 移动 / 快走 |
| `E` | 与准星对准的人物、门或线索交互；勘验中继续检查，完成后收起面板 |
| `B` | 打开或关闭背包（证物、证词、嫌疑人及案件板） |
| `Tab` | 在漫游时也可打开卷宗，在面板内用于切换控件 |
| `M` | 平面图与勘查记录，可传送到已开放房间 |
| `T` | 开关手电筒 |
| `1`–`9` | 查看对应序号的证据 |
| `F` | 满足条件后进入指控 |

第一人称中，按 `E` 打开勘验或审讯面板并显示鼠标。用鼠标点击勘验步骤，按 `Esc` 或点击收起可回到第一人称。按 `B` 打开背包，再按 `B` 或 `Esc` 收起并恢复鼠标锁定。

审讯时直接打字提问。提到已获得的证物名称或编号可以就该证物追问，质疑已记录的证词可触发案件预设的矛盾。点「记入卷宗」可保存人物原话，在背包中查看。正式指控只填凶手、凶器、动机和作案过程四项；结案后的复盘页可「返回主页面」。

片头音效自动播放，并遵循游戏的音量和静音设置。若浏览器要求用户先与页面交互，点击画面任意位置或按键即可播放剩余片头音效。火柴、引燃和翻页声剪自 Joseph Sardin 的 CC0 实录。[Match #1](https://bigsoundbank.com/match-s0004.html) · [Cigarette, Ignition](https://bigsoundbank.com/cigarette-ignition-s2131.html) · [Great Page that Turns #1](https://bigsoundbank.com/great-page-that-turns-1-s0362.html)
设置里可返回案件目录、切换画质（电影 / 性能）、调整鼠标灵敏度、手电筒和静音。没有 WebGL 的环境
（旧显卡、测试环境）不渲染 3D，改用平面图勘查列表，玩法不受影响。
`frontend/vite.fx-preview.config.ts` 是开发用的背景氛围预览页，不属于游戏流程。

## 先玩全案命令行

首次准备 Python 依赖，然后启动。CLI 不需要 `.env`、数据库、Node.js 或模型密钥。
首次安装可能下载依赖；安装完成后，运行和领域测试均可离线进行。

```bash
cd backend
uv sync --locked
uv run --offline truing-play
```

进入游戏后输入 `look` 查看已开放场景与调查点，`help` 看操作。以下是一条基本操作路径，
你也可以先集齐证据再审讯，或完全跳过审讯后指控：

```text
look
inspect A01
inspect A02
inspect A03
bag
talk NPC01
ask 停电时你在哪里？
topics
topic Q01
contradict K03 E03
present E01
present E03
back
accuse
submit
```

`submit` 会依次询问凶手、凶器、动机、过程步骤、引用证据、步骤证据关联和解释。
候选均在 `accuse` 中列出，过程编号按顺序用逗号分隔，关联使用 `步骤编号:证据编号`。
引用与解释可留空；评分只看凶手、凶器、动机和过程顺序，引用证据不再加分。
填写中输入 `/cancel` 可取消，`back` 可返回调查。
只有最终输入 `确认` 才正式结案，之后不能修改本局。`review` 重读复盘，`quit` 退出。

错误答案正常结案；无效编号、未持有的引用、非法阶段会拒绝且不改变状态。
普通问题只取得当前固定说法，不解析自由文本、不加压、不发放证据。
`topic` 追问预设话题，回答记为该角色的未核验证词；`contradict` 用已记录的证词和持有的证据指出矛盾，
成立时首次加压，但不直接击破谎言。出示无关证据或指错矛盾会让角色更戒备，
连续两次后角色回避，`back` 结束审讯再进入即可恢复。
证词标为未经核验，NPC 只承认已获准的那一层信息。

离线检查不需要启动数据库，在 `backend/` 内执行：

```bash
uv run --offline ruff format --check src tests
uv run --offline ruff check src tests
uv run --offline mypy
uv run --offline pytest -q tests/domain tests/application tests/test_cli.py tests/test_architecture.py tests/test_frontend_contract.py
```

全案的人工评分与路径预期在 `backend/tests/data/expected/full_case_verdicts.json` 和
`full_case_paths.json`，与被测规则函数独立编写；覆盖三结局、无招供 100 分、两层谎言的
正序与逆序、无关与回避、话题与矛盾、六阶段动作矩阵和终端交互。CLI 交互测试禁止套接字连接。
这些预期尚待真人复核，不冒充人工验收结果。

`.github/workflows/ci.yml` 分四个任务：后端离线任务运行 Ruff 和上述离线检查；
数据库任务启动与 `compose.yaml` 同一摘要的 PostgreSQL 18 服务，运行完整 pytest；
前端运行格式、类型、lint、测试和构建；E2E 任务构建前端并用真实浏览器验证通关与可访问性。
分支推送和 PR 触发 CI，历史标签推送不重复触发。CI 不使用模型密钥。

## 开发环境

采用**数据库用 Docker、前后端本机运行**的方式。Docker 不是架构上的硬性要求，
但本仓库的标准启动流程使用 Compose 管理 PostgreSQL，不需要另装本机数据库。
不需要 Redis、消息队列、向量数据库或本地大模型。模型生成默认关闭，启动与测试不调用
模型 API、不需要 API 密钥；启用方法见[启用模型](#启用模型)。

| 工具 | 本项目基线 | 用途 |
| --- | --- | --- |
| Python | 3.12，见 `backend/.python-version` | FastAPI、SQLAlchemy、Alembic |
| uv | 当前验证为 0.12.23 | 安装 Python 依赖，创建项目内 `.venv` |
| Node.js / npm | Node.js 24，见 `frontend/.nvmrc`；本机 npm 11 | Vue 3、TypeScript、Vite |
| Docker / Compose | 支持 `docker compose up --wait` | 启动独立数据库容器 |
| PostgreSQL | 18；当前固定镜像为 18.6 | 开发库 `truing`、测试库 `truing_test` |

Python 和前端的具体依赖版本分别固定在 `backend/uv.lock` 和 `frontend/package-lock.json`。
前端当前使用 Element Plus、Pinia、ECharts 与 Three.js（3D 漫游）；单页应用尚不需要 Vue Router。
数据库镜像使用摘要固定，升级补丁版本时需要显式更新 `backend/compose.yaml` 中的摘要并重新验证。

安装 uv 可参考 [uv 官方安装说明](https://docs.astral.sh/uv/getting-started/installation/)。
Node.js 版本要求参见 [Vite 官方文档](https://vite.dev/guide/)。
PostgreSQL 18 的持久卷挂载到 `/var/lib/postgresql`，遵循
[官方镜像说明](https://hub.docker.com/_/postgres)，不沿用旧版本的挂载目录。

### 首次安装

只在首次创建配置时复制 `.env`，不要覆盖已有配置。`.env` 只供后端和数据库使用，放在 `backend/` 内。

```bash
cd backend
cp .env.example .env
uv sync --locked
docker compose up -d --wait
uv run alembic upgrade head
uv run python -m backend.import_case assets/cases/case_001/v1/case.json
uv run python -m backend.import_case assets/cases/case_002/v1/case.json

cd ../frontend
npm ci
```

`import_case` 是离线发布步骤：校验案件文件（`guard.json` 与 `case.json` 同目录，必需），写入静态定义表，确认数据库能还原出同一份定义后发布。
同一版本重复导入内容与护栏一致时不做修改；已发布版本内容或护栏不同会被拒绝，修订必须换版本号。
后端启动时不会自动导入案件。

`backend/.env.example` 中是仅限本机开发的示例数据库账号，不含模型密钥。
数据库端口只绑定 `127.0.0.1`，开发账号具有数据库管理权限；正式部署需要单独配置运行与维护权限。
项目数据库使用独立 Compose 项目和命名卷，不复用其他项目的 MySQL 或 Redis。
`backend/assets/database/init.sql` 仅在数据卷首次初始化时建立 `truing_test`。

### 日常启动与停止

终端一在 `backend/` 内启动数据库和后端，修改后端文件后自动重载：

```bash
cd backend
docker compose up -d --wait
uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir src/backend
```

终端二在 `frontend/` 内启动前端，修改页面后热更新：

```bash
cd frontend
npm run dev
```

- 游戏页面：[http://127.0.0.1:5173](http://127.0.0.1:5173)。
- API 文档：[http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)。
- `GET /api/v1/health`：进程存活检查，不依赖数据库。
- `GET /api/v1/ready`：真实执行数据库查询，成功返回 200，连接失败返回 503。

### 接口概览

主要资源与写接口如下（均挂在
`/api/v1/sessions/{session_id}` 下，写接口仍需 `Idempotency-Key` 与
`X-Expected-State-Version`）：

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/scenes`、`/scenes/{scene_id}` | GET | 已开放场景列表/详情；未开放统一 404 `SCENE_NOT_FOUND` |
| `/scenes/{scene_id}/investigations` | POST | 指定场景内调查；动作不属于该场景 422 `INVALID_ACTION_REFERENCE` |
| `/evidence`、`/evidence/{evidence_id}` | GET | 证据背包/详情；未持有与不存在统一 404 |
| `/npcs`、`/npcs/{npc_id}` | GET | 四名可审讯人物；其余人物不出现 |
| `/npcs/{npc_id}/conversations` | GET/POST | 固定模式聊天历史（`limit`、`before_seq` 分页）与发起聊天 |
| `/conversations/{conversation_id}` | GET | 单轮对话（聊天回执的 `Location` 指向它） |
| `/npcs/{npc_id}/evidence-presentations` | POST | 出示证据，同事务创建一轮对话 |
| `/relationships`、`/timeline` | GET | 已确认关系图与时间线 |
| `/accusation-options` | GET | 指控候选（不含答案） |
| `/accusation-draft` | GET/PUT | 草稿读取与保存（仅指控阶段） |
| `/conversations/{conversation_id}/reply-retries` | POST | 显式重试一次失败的生成回复（仅限允许重试的降级轮次） |

前端通过 `/api/v1` 代理访问本机 8000 端口，无需配置跨域通配符。
后端用 HttpOnly 匿名 Cookie 识别访问者，写请求校验 `Origin`（默认允许 5173 和 4173 端口的
`127.0.0.1` 与 `localhost`，可用 `ALLOWED_ORIGINS` 环境变量覆盖）。
前端静态资源仅来自 `frontend/public/`，案件和提示词只在 `backend/assets/`，不对外提供。
当前所有服务均只绑定本机地址，适用于本机开发。

前后端分别按 `Ctrl+C` 停止。在 `backend/` 内停止数据库并保留数据：

```bash
docker compose stop
```

需要移除本项目容器及网络时执行 `docker compose down`，命名卷仍保留。
不要在保留存档时加 `-v`，该参数会删除本项目数据库卷。
容器没有配置开机自启，重启电脑后按上述步骤启动即可。

### 启用模型

生成默认关闭；关闭时页面与 v0.3 完全一致，每轮立即返回固定回复。启用前在 `backend/.env`
设置以下变量（`.env.example` 有全部默认值，不要提交真实密钥）：

```bash
LLM_ENABLED=true
LLM_ENABLED_NPCS=["*"]
LLM_BASE_URL=https://api.example.com/v1
LLM_MODEL=（供应商与模型名）
LLM_API_KEY=（密钥，只存于 .env）
```

- 使用 DeepSeek 官方 API 时设置 `LLM_PROVIDER=deepseek`、`LLM_BASE_URL=https://api.deepseek.com`、
  `LLM_MODEL=deepseek-flash` 和 `LLM_RESPONSE_FORMAT=json_object`。此配置关闭思考模式以适配角色短回复。
- 服务商不支持结构化输出（`json_schema`）时设 `LLM_RESPONSE_FORMAT=json_object`；
  两种模式下回复都必须恰好是 `{"text": ...}`，否则按无效输出回退。
- `LLM_ENABLED=true` 但 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY` 缺任一项，后端启动直接失败，不静默降级。
- 硬预算（整局不变）：单局调用 `LLM_SESSION_CALL_LIMIT=60`、单局 token `LLM_SESSION_TOKEN_LIMIT=200000`；
  单轮时限 `LLM_TIMEOUT_SECONDS=30`，输出上限 400 token。额度用尽后只返回固定回复，重试返回 429。
- `LLM_ENABLED_NPCS` 默认为 `["*"]`（全部可审讯角色走模型），也可指定角色编号列表限制范围；每个角色的记忆按
  授权段隔离，旧段历史退出模型上下文，玩家回看不受影响。
- 密钥不进日志、API 响应或 `llm_attempt` 表；发给模型的 messages 只含该角色获准内容，
  服务端再做泄漏词表兜底检查，命中即丢弃并回退固定回复。
- 失败（超时、限流、无效输出、额度不足）都降级为本轮固定回复；失败轮次可由玩家显式重试，
  至多两次，页面按钮只在服务器允许时出现。
- 关闭方法：把 `LLM_ENABLED` 改回 `false` 并重启后端，无需清理数据。

### 检查与测试

先启动数据库，再分别在两个子目录内执行。浏览器端到端测试（后端目录）需要先构建前端并
安装 Playwright Chromium，只在需要时显式运行（默认检查排除它们）：

```bash
cd frontend && npm run build && cd ../backend
uv run playwright install chromium
uv run pytest tests/e2e -m e2e
uv run pytest tests/performance -m performance
```

真实模型评测（可选，需要模型服务凭据与预算，默认跳过）：

```bash
RUN_LIVE_LLM_TESTS=1 uv run pytest -m live_llm
```

其余检查命令：

```bash
cd backend
uv run ruff format --check src tests
uv run ruff check src tests
uv run pytest -q
uv run alembic check

cd ../frontend
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
```

后端检查在真实 PostgreSQL 18 上验证：迁移可升级、可回退且与模型一致；复合外键、唯一效果和唯一结案；
写入证据后注入故障整体回滚；同键重发、同键异载荷、跨访客访问、过期版本和并发提交；
API 完整通关并在重启后续玩；追问、指出矛盾、回避和不兼容旧存档的处理；
固定模式对话轮次、分页与幂等；草稿保存、保留与提交冻结；迁移带切片数据升级与空库降级。
前端检查验证写请求协议、断线后查询原请求、保存失败不显示成功、用同一键重试，
以及全案页面的 `data-testid` 契约、四人物审讯、对话记录、关系与时间线、草稿与复盘。
数据库缺失时集成检查直接失败，不跳过。
测试通过 `TEST_DATABASE_URL` 使用独立库，要求数据库名以 `_test` 结尾，且不能与开发库相同；
测试会重建该库的表结构。

pytest 禁止自动加载宿主机插件，避免本机 ROS 的 `PYTHONPATH` 干扰；
未来引入异步或浏览器插件时需显式通过 `-p` 启用。
普通检查不使用真实模型；真实模型评测套件已实现，需凭据和预算后单独启用。
备份恢复自动测试需要 PATH 上有 PostgreSQL 18 的 `pg_dump` 和 `pg_restore`，缺少时明确跳过。
历史手动演练已在 PostgreSQL 18.6 验证备份、恢复后存档一致且可继续游玩；记录保存在 Git 历史中。

自动格式化命令：

```bash
cd backend
uv run ruff format src tests

cd ../frontend
npm run format
```

构建产物位于 `frontend/dist/`，不纳入 Git。
`npm run preview` 可在本机 4173 端口预览构建，后端仍需运行。
这些命令用于开发验证；部署配置与操作见下文“部署与备份”。

### 数据库迁移

Alembic 已连接 `DATABASE_URL`，模型统一从
`backend/src/backend/infrastructure/database/models/__init__.py` 的 `Base.metadata` 注册。
首个迁移 `0001` 只建切片用到的 15 张表：案件版本、人物、私有知识、场景、证据与前置依赖、谎言层，
以及访问者、游戏会话、已持有证据、NPC 状态、幂等请求、事件日志、一次性效果和正式指控。
对话、模型调用、关系图和时间线的表随后续版本加入。修改模型后，可在 `backend/` 内生成和执行迁移：

```bash
uv run alembic revision --autogenerate -m "Add case tables"
uv run alembic upgrade head
```

自动生成的迁移必须检查约束、索引和数据变更，再执行。
迁移文件保存在 `backend/src/backend/infrastructure/database/migrations/versions/`。

迁移 `0002` 为追问证词和回避增加字段；迁移 `0003` 增加全案需要的静态表与列
（关系图、时间线、谎言链、人物性格、证据种类与关键标记、场景开放条件）、
运行表 `conversation` 与 `conversation_message`，并让每个可审讯人物各有一行 `npc_state`。
已有开发库升级后，需要导入全案案件文件：

```bash
uv run alembic upgrade head
uv run python -m backend.import_case assets/cases/case_001/v1/case.json
uv run python -m backend.import_case assets/cases/case_002/v1/case.json
```

迁移 `0004` 增加模型调用记录与生成字段，`0005` 增加记忆授权段与摘要，`0006` 为案件模板增加 `guard_json` 护栏列（升级到 `0006` 后需对已发布案件重跑一次 `import_case` 回填护栏，否则该案的模型生成会保持关闭）。
规则执行版本升为 `full-1` 后，旧的 `2-slice` 及更早存档原样保留，但不能继续。
正式指控改为凶手、凶器、动机、作案过程四项后，规则执行版本升至 `full-2`：
`case_001` 修订为 `4-full`、`case_002` 修订为 `2-full`，旧的 `3-full` / `1-full` 模板与存档原样保留，但不再出现在案件目录、也不能继续。
页面会提示存档无法读取并显示案件列表；玩家确认后，新局取代它成为当前存档。
注意：`alembic downgrade 0002` 会丢弃全案静态新增列与 `lie_chain`、`relationship`、
`timeline_event` 三张表（仅验证空库降级）；若在开发库执行过降级再升级，
需要删除 `case_001` 已发布的模板行（当前为 `4-full`）后重新执行上面的导入命令。

### 部署与备份

部署形态是"静态前端 + 单个后端进程 + PostgreSQL"，只有 web 一个对外端口。

```bash
# 1. 构建前端静态资源（deploy 的 nginx 挂载这个目录）
cd frontend && npm ci && npm run build && cd ..

# 2. 构建后端镜像
docker build -t truing-api:latest -f backend/Dockerfile backend

# 3. 准备部署配置
cp backend/deploy/.env.example backend/deploy/.env
#    编辑 backend/deploy/.env：数据库口令、ALLOWED_ORIGINS、COOKIE_SECURE 等

# 4. 启动数据库与 API、web
docker compose -f backend/deploy/compose.yaml --env-file backend/deploy/.env up -d --wait db

# 5. 一次性命令：迁移与案件导入（不随容器启动自动执行；guard.json 与 case.json 同目录，必需）
docker compose -f backend/deploy/compose.yaml --env-file backend/deploy/.env run --rm   --entrypoint "" api uv run alembic upgrade head
docker compose -f backend/deploy/compose.yaml --env-file backend/deploy/.env run --rm   --entrypoint "" api uv run python -m backend.import_case assets/cases/case_001/v1/case.json
docker compose -f backend/deploy/compose.yaml --env-file backend/deploy/.env run --rm   --entrypoint "" api uv run python -m backend.import_case assets/cases/case_002/v1/case.json

# 6. 启动 web 与 api
docker compose -f backend/deploy/compose.yaml --env-file backend/deploy/.env up -d
```

- 健康检查：`curl http://127.0.0.1:8080/api/v1/health`（进程）与
  `curl http://127.0.0.1:8080/api/v1/ready`（数据库）。
- HTTP 演示环境把 `COOKIE_SECURE` 设为 `false`，否则浏览器不带会话 Cookie；
  走 HTTPS 反代时保持 `true`。
- 升级：重新构建镜像与前端后，先 `docker compose ... up -d --wait db`，再执行第 5 步的
  迁移命令（升级到 `0006` 后对已发布案件重跑一次 `import_case`），然后 `docker compose ... up -d` 替换 api/web。
- 备份（与开发库相同的命令，替换端口与口令）：

```bash
docker compose -f backend/deploy/compose.yaml exec db   pg_dump -U truing -Fc -d truing > backup-$(date +%F).dump
# 恢复：先停止 api，重建库（或删卷重建），再恢复
cat backup-2026-11-02.dump | docker compose -f backend/deploy/compose.yaml exec -T db   pg_restore -U truing -d truing --no-owner --clean
```

### 常见问题

- 找不到 `uv`：将 `~/.local/bin` 加入当前终端的 `PATH`，或用 `~/.local/bin/uv` 执行。
- uv 提示无法硬链接：缓存与仓库在不同分区时会自动复制，不影响运行；可设置 `UV_LINK_MODE=copy`。
- 数据库端口占用：同时修改 `backend/.env` 的 `POSTGRES_PORT`、`DATABASE_URL` 和 `TEST_DATABASE_URL` 中的端口，再重建本项目容器。
- 前端 5173 端口被占用：开发服务会明确退出；可用 `npm run dev -- --port 5174` 指定其他端口。
- 后端 8000 端口被占用：启动时修改 `--port`，并同步修改 `frontend/vite.config.ts` 的代理地址。
- 修改数据库账号后无法连接：镜像中的初始化变量只对空卷生效，已有卷的账号不会随 `backend/.env` 自动更改。
- 页面显示连接失败：在 `backend/` 内检查 `docker compose ps`、`docker compose logs db` 和后端终端，然后点击“重新检查”。
- 已有开发卷但缺少测试库：在 `backend/` 内执行 `docker compose exec db sh -c 'createdb -U "$POSTGRES_USER" truing_test'`，不必删除开发数据。

## 目录结构

```text
.
├── README.md
├── .github/workflows/ci.yml       # 自动化检查
├── backend/
│   ├── src/backend/              # API、应用、领域、数据库与模型接入
│   ├── assets/                   # 案件、提示词与数据库初始化资源
│   ├── tests/                    # 单元、集成、浏览器与模型评测
│   ├── deploy/                   # 部署配置与反向代理
│   ├── pyproject.toml
│   ├── uv.lock
│   ├── alembic.ini
│   ├── compose.yaml
│   └── Dockerfile
└── frontend/
    ├── src/                      # Vue 页面、组件、状态与 API 客户端
    │   ├── components/stage/     # 舞台、卷宗抽屉、序章与设置
    │   ├── components/explore/   # 3D 世界宿主、HUD、平面图与检视浮层
    │   └── world3d/              # Three.js 引擎、场景构建、瞄准、声场与后处理
    ├── public/                   # 立绘、场景图与 CC0 音频
    ├── tests/                    # 组件与页面行为检查
    ├── package.json
    └── package-lock.json
```

案件包与提示词只供后端读取，前端只通过 API 获取公开内容。
本地配置、依赖、缓存、构建产物、测试报告和数据库备份由 `.gitignore` 排除，不提交到仓库。
