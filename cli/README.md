# OpenDraw 命令行 / HTTP 接口 / MCP 服务器

**[中文](#中文) | [English](#english)**

---

## 中文

不打开窗口，在后台使用 OpenDraw 的化学功能：离线 IUPAC 命名、分子式、分子量、精确质量、InChI / InChIKey、cLogP / tPSA 等性质、结构检查、结构图（PNG / SVG）、格式转换（MOL、SDF、SMILES、CDXML、CDX、OpenDraw）和 NMR 预测。结果和 OpenDraw 编辑器里完全一样，因为用的是同一份程序代码（`index.html` + RDKit）。全部离线运行，不联网。

适合：批量给化合物表生成名称、分子量和结构图；把 OpenDraw 接到 ELN、LIMS、CMC 数据管理系统等网页系统的后台；让 AI 助手（通过 MCP）调用。

### 安装

需要 **Node.js 20.19 或更新版本**（https://nodejs.org ，选 LTS）。

- **发布包**：从 [Releases](../../releases) 下载 `OpenDraw-CLI-v<版本>.zip`，解压即可，不用联网安装。Windows 用 `opendraw.cmd`，macOS / Linux 用 `./opendraw`。
- **从源码**：在本仓库的 `cli/` 文件夹运行 `npm install`，然后用 `node cli/bin/opendraw.js`（或 `npm link` 后直接用 `opendraw`）。

下面的例子都写成 `opendraw`。

### 命令

```bash
opendraw info "CC(=O)Oc1ccccc1C(=O)O"            # 全部信息（JSON）
opendraw name "CC(=O)Oc1ccccc1C(=O)O"            # 2-(acetyloxy)benzoic acid
opendraw convert aspirin.cdx -o aspirin.png       # 结构图，默认 300 dpi，--dpi 600 可改
opendraw convert "CCO" -o ethanol.svg --transparent
opendraw convert old.cdx -o new.mol               # 格式转换：svg png mol sdf smi cdxml cdx od
opendraw convert old.cdx --to inchikey            # 也可输出 smiles / inchi / inchikey
opendraw nmr "CCOC(C)=O" --nucleus 13C --solvent DMSO-d6
opendraw batch 化合物.csv -o 结果.csv --images 结构图
opendraw serve --host 0.0.0.0 --port 8765 --token 改成你的密码
opendraw mcp
```

结构可以是 SMILES、InChI、文件（.mol .sdf .cdxml .cdx .od .smi，或 OpenDraw 保存的 .png），或用 `-` 从标准输入读。

`info` 输出示例（节选）：

```json
{"smiles":"CC(=O)Oc1ccccc1C(=O)O","formula":"C9H8O4","molecularWeight":180.16,"exactMass":180.0423,
 "mz":{"M":180.0423,"M+H":181.0495,"M+Na":203.0315,"M-H":179.035},"name":"2-(acetyloxy)benzoic acid",
 "inchikey":"BSYNRYMUTXBXSQ-UHFFFAOYSA-N","properties":{"cLogP":1.31,"tPSA":63.6,...},"warnings":[]}
```

离线命名器对没把握的结构不给名称（`name` 为 null，`nameError` 说明原因），不会给一个可能错的名字。

### 批量处理

输入可以是：

- `.csv` / `.tsv`（Excel 另存为 CSV UTF-8）：结构列的表头叫 `smiles`、`structure`、`结构` 或 `结构式` 之一，编号列叫 `id`、`name`、`编号`、`名称`、`批号` 等之一；没有这些表头时第一列当结构、第二列当编号。也可用 `--column 列名` / `--id-column 列名` 指定。
- `.smi` / `.txt`：每行一个 SMILES，后面可跟名称。
- `.sdf`：每个记录一个结构，标题行当编号。

输出 `.csv`（带 BOM，Excel 直接打开不乱码）的列：编号、输入、是否成功、名称、分子式、分子量、精确质量、SMILES、InChIKey、InChI、[M+H]⁺、cLogP、tPSA、氢键供体 / 受体、可旋转键、手性中心、结构提醒、图片文件、错误，原表的其他列附在后面。输出 `.json` 则是完整信息。`--images 文件夹` 会给每个结构存一张图（文件名 = 编号）。读不了的行写明错误，不会中断整批。

速度参考（普通笔记本）：启动约 1 秒，之后每个结构约 20 毫秒，带 PNG 图约 60 毫秒；500 个结构约 10 秒。我们用 500 个 PubChem 化合物核对过：InChIKey 500 个全部一致，分子量在 PubChem 给出的小数位内全部一致。

### HTTP 接口（给网页系统的后台用）

```bash
opendraw serve --port 8765                                   # 只本机可访问
opendraw serve --host 0.0.0.0 --port 8765 --token 你的密码     # 局域网其他电脑可访问，需要令牌
```

同一个地址还提供网页编辑器（`http://服务器:8765/`），可以直接用 iframe 嵌进你的系统，见 [embed/README.md](../embed/README.md)。不要编辑器时加 `--no-editor`。

| 接口 | 说明 |
|---|---|
| `GET /api/health` | `{ok, version}`，不需要令牌 |
| `GET /api/render?structure=<SMILES>&format=png` | 直接返回图片，可以写在 `<img src>` 里（`format=svg` 也行，`dpi=600`） |
| `GET /api/info?structure=<SMILES>` | 全部信息（JSON） |
| `POST /api/info` | `{"structure": "..."}` → 全部信息 |
| `POST /api/name` | `{"structure": "..."}` → `{name, error, smiles}` |
| `POST /api/convert` | `{"structure": "...", "format": "mol"}` → 文件内容；加 `"base64": true` 返回 JSON |
| `POST /api/nmr` | `{"structure": "...", "nucleus": "13C", "solvent": "CDCl3"}` |
| `POST /api/batch` | `{"structures": ["CCO", {"id": "A-001", "structure": "..."}], "images": "png"}` → 每个结构一条结果（最多 5000 个） |

`structure` 可以是 SMILES、InChI、MOL / SDF 文本、CDXML 文本；`.cdx` 文件用 `{"base64": "..."}`，或者把文件原样 POST 上来。设了令牌时，请求头加 `Authorization: Bearer 你的密码`（`<img>` 里可以用 `&token=...`）。默认允许任何网页跨域调用（`--cors https://你的系统地址` 可只允许一个）。

```bash
curl -s http://localhost:8765/api/info -H "Content-Type: application/json" -d '{"structure":"CN1C=NC2=C1C(=O)N(C(=O)N2C)C"}'
```

```python
import requests
r = requests.post("http://localhost:8765/api/batch", json={"structures": ["CCO", "c1ccccc1O"]},
                  headers={"Authorization": "Bearer 你的密码"})
for x in r.json(): print(x["id"], x.get("name"), x.get("formula"), x.get("molecularWeight"))
```

```javascript
const r = await fetch('/api/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structure: 'CCO' }) });
const info = await r.json(); // info.name, info.formula, info.molecularWeight ...
```

长期运行：Windows 可用“任务计划程序”开机运行 `opendraw.cmd serve ...`，Linux 可用 systemd 或 pm2。一个进程同一时间处理一个结构（请求会排队），需要更高吞吐时可以开多个端口做负载均衡。

### MCP（给 AI 助手用）

`opendraw mcp` 在标准输入 / 输出上运行 MCP 服务器，提供 6 个工具：`structure_info`、`structure_name`、`draw_structure`（返回 PNG 图片）、`convert_structure`、`predict_nmr`、`batch_structure_info`。

配置示例（Claude Desktop 的 `claude_desktop_config.json`，或其他支持 MCP 的程序）：

```json
{
  "mcpServers": {
    "opendraw": { "command": "node", "args": ["C:\\OpenDraw-CLI\\cli\\bin\\opendraw.js", "mcp"] }
  }
}
```

Claude Code：`claude mcp add opendraw -- node /path/to/OpenDraw-CLI/cli/bin/opendraw.js mcp`

### 在 Node.js 程序里直接调用

```javascript
const { createEngine } = require('./cli/lib/engine');
const od = await createEngine();
const info = await od.info('CCO');                       // 同 opendraw info
const png = await od.convert('CCO', 'png', { dpi: 300 }); // Buffer
const nmr = await od.nmr('CCO', '1H');
```

### 说明

- PNG 图里带有结构数据（和编辑器复制出去的图一样），用 OpenDraw 打开或 `opendraw info 图.png` 可以还原成结构。
- PNG 用自带的 Liberation Sans 字体画原子标签（和 Arial 等宽）；中文文字需要系统里有中文字体（Windows / macOS 自带）。
- 发布包里没有识图模型（`ocr/`，约 120 MB）。`serve` 提供的编辑器若要用识图，把网页版发布包里的 `ocr/` 文件夹复制到 `app/` 里。
- NMR 数据来自 nmrshiftdb2（nmrshiftdb2 数据库许可），其余见 `THIRD_PARTY_NOTICES.txt`。

---

## English

Use OpenDraw's chemistry without a window: offline IUPAC names, formula, molecular weight, exact mass, InChI/InChIKey, properties (cLogP, tPSA, ...), structure checks, pictures (PNG/SVG), file conversion (MOL, SDF, SMILES, CDXML, CDX, OpenDraw) and NMR prediction. Results match the editor exactly: the engine runs the editor's own code (`index.html` + RDKit) in a DOM emulator. Fully offline.

**Install:** Node.js 20.19+. Download `OpenDraw-CLI-v<version>.zip` from Releases and unzip (no npm needed), then use `opendraw.cmd` (Windows) or `./opendraw` (macOS/Linux). From source: `npm install` in `cli/`, then `node cli/bin/opendraw.js`.

**Commands:** `info`, `name`, `convert -o file.(svg|png|mol|sdf|smi|cdxml|cdx|od)` or `--to smiles|inchi|inchikey`, `nmr [--nucleus 13C] [--solvent ...]`, `batch list.(csv|smi|sdf) -o results.(csv|json) [--images dir]`, `serve [--host] [--port 8765] [--token] [--cors origin] [--no-editor]`, `mcp`. Run `opendraw --help` for details.

**HTTP API:** `GET /api/health`, `GET /api/render?structure=&format=png|svg` (usable in `<img src>`), `GET|POST /api/info`, `POST /api/name`, `POST /api/convert {structure, format, base64?}`, `POST /api/nmr {structure, nucleus, mhz, solvent}`, `POST /api/batch {structures:[...], images?}`. With `--token`, send `Authorization: Bearer <token>`. The same server also serves the web editor at `/` for embedding (see `embed/README.md`).

**MCP tools:** `structure_info`, `structure_name`, `draw_structure`, `convert_structure`, `predict_nmr`, `batch_structure_info`. Configure your MCP client to run `node <path>/cli/bin/opendraw.js mcp`.

**Library:** `const od = await require('./cli/lib/engine').createEngine(); await od.info('CCO');`

Speed: about 1 s to start, then ~20 ms per structure (~60 ms with a PNG). Checked against 500 PubChem compounds: all 500 InChIKeys agree, and all molecular weights agree to PubChem's rounding.
