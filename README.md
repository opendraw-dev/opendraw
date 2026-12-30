<img src="assets/icons/opendraw.svg" width="72" alt="OpenDraw logo">

# OpenDraw 化学绘图

**[中文](#中文) | [English](#english)**

---

## 中文

OpenDraw 是一个免费、开源、可离线使用的化学结构绘图软件，面向日常化学、药物研发和 CMC 工作。它可以作为桌面程序（Windows / macOS，基于 Electron）运行，也可以直接在浏览器里打开 `index.html` 使用。

### 主要功能

- 绘制结构式：键、环、链、原子标签、立体键、电荷、自由基、反应箭头（含弯曲箭头）、加号、文字、表格、框和括号
- 默认使用 ACS Document 1996 样式，也可以给单个对象套用其他期刊样式
- 复制 / 粘贴 SMILES、MOL；打开 `.cdx` / `.cdxml` 文件
- 另存为 / 导出多种格式：OpenDraw（`.od`）、CDX、CDXML、MOL、SDF、SMILES、PNG、JPEG、BMP、TIFF、SVG、PDF（图片默认 300 dpi，可选透明背景）
- 离线 IUPAC 命名（含 R/S、E/Z）、分子式、分子量、cLogP、tPSA、InChIKey、结构检查（基于 RDKit）
- 化合物信息：在结构下方加分子式、分子量、精确质量、元素分析（中文或英文），并可显示质谱同位素峰图
- 复制到 Word / Outlook：复制出去的图片里带有结构数据，可以贴回 OpenDraw 继续编辑；Windows 上还可以在 Word 里双击嵌入对象直接编辑（`ole/`）
- NMR 预测（1H / 13C，基于 nmrshiftdb2 实验数据）和质谱图（多种离子、同位素精细结构），可点峰在结构上高亮
- 名称转结构：英文 IUPAC / 系统名和不少常用名离线解析（基于 OPSIN）；CAS 号和商品名查 PubChem（需联网）
- 识图：从截图或图片识别结构式，变成可编辑结构（离线，基于 MolScribe 模型）
- CMC 设备模板（反应釜、冷凝器、离心机、制剂设备等），设备有接口，可用管线连接、旋转，用于简单的工艺流程图
- 按结构到 ChemicalBook 搜索（需联网，CAS 号来自 PubChem）
- 中文界面（默认），可切换英文；支持中文文字标注
- 结构模板、反应式一键整理
- 多页、页面设置（含 PPT 尺寸）、打印预览、标尺、对齐、快捷键
- 多窗口、崩溃后自动恢复未保存的绘图、滚动条、可改页面背景色

### 使用

**浏览器：** 下载本仓库，双击 `index.html` 即可（`RDKit_minimal.js`、`rdkit-wasm.js`、`nmrdb.js`、`nmrml.js` 和 `ocr/` 文件夹必须和它放在同一个文件夹）。

**桌面版（开发运行）：**

```bash
npm install
npm start
```

已打包的 Windows / macOS 版本在 [Releases](../../releases) 页面下载，版本变化见 [CHANGELOG.md](CHANGELOG.md)。如果 Windows 版一打开就闪退，可用 `OpenDraw.exe --safe-mode` 启动（关闭 GPU 和沙盒）；上次启动失败时程序也会自动进入安全模式。安装说明见 [Windows](docs/INSTALL-Windows-zh.txt) / [Mac](docs/INSTALL-Mac-zh.txt)。

### 接入其他系统（网页版、命令行、HTTP 接口、MCP）

- **网页版 + 嵌入**：Releases 里的 `OpenDraw-Web-v<版本>.zip` 是纯静态文件，放到任何网页服务器上即可团队共用；用 `<iframe>` 和 `embed/opendraw-embed.js` 可以把编辑器嵌进 ELN、LIMS、CMC 数据管理等网页系统，放入 / 读出结构（SMILES、MOL、CDXML、CDX、PNG）和名称、分子量。见 [embed/README.md](embed/README.md)。
- **命令行 / HTTP 接口 / MCP**：`OpenDraw-CLI-v<版本>.zip`（需要 Node.js 20.19+），不开窗口批量生成名称、分子式、分子量、InChIKey、结构图，做格式转换和 NMR 预测；`opendraw serve` 提供 HTTP 接口给系统后台调用，`opendraw mcp` 给 AI 助手调用。见 [cli/README.md](cli/README.md)。

### 目录结构

| 文件 | 说明 |
|---|---|
| `index.html` | 整个绘图程序（单文件，HTML + JS + CSS） |
| `main.js`, `preload.js`, `snip.html` | Electron 桌面外壳（剪贴板、保存、打印、Office 嵌入、截屏识图） |
| `RDKit_minimal.js`, `rdkit-wasm.js` | RDKit WebAssembly 版（BSD 许可，第三方） |
| `nmrdb.js`, `nmrml.js` | NMR 位移数据表和 1H 预测模型，来自 nmrshiftdb2（nmrshiftdb2 数据库许可，不是 MIT） |
| `nmr/` | 生成 `nmrdb.js` / `nmrml.js` 的工具和格式说明 |
| `ocr/` | 识图模型（MolScribe，MIT）和 ONNX Runtime Web（MIT），编码器分成 4 个文件 |
| `ole/` | Windows Office 嵌入辅助程序（C#，.NET Framework 4.8） |
| `cli/` | 命令行、HTTP 接口、MCP 服务器（Node.js），`cli/scripts/pack.sh` 生成网页版和命令行发布包 |
| `embed/` | 把编辑器嵌入其他网页的帮助脚本、示例和说明 |
| `opendraw.png`, `assets/icons/` | 程序图标（SVG、PNG、ICO、ICNS） |
| `docs/` | 说明文档 |

编译 `ole/`：`dotnet build ole/ZMOle.csproj -c Release`（需要 .NET SDK 8），把生成的 `opendraw-ole.exe` 放到打包后程序的 `resources/` 文件夹。

### 许可

OpenDraw 采用 [MIT 许可](LICENSE)。第三方组件（RDKit、Electron、MolScribe、ONNX Runtime）和 nmrshiftdb2 数据的许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。

本项目与任何商业化学软件厂商无关。CDX / CDXML 仅作为文件格式提及，以便互通。

---

## English

OpenDraw is a free, open-source, offline chemical structure drawing app for everyday chemistry, drug discovery and CMC work. It runs as a desktop app (Windows / macOS, built on Electron) or directly in a browser by opening `index.html`.

### Features

- Draw structures: bonds, rings, chains, atom labels, stereo bonds, charges, radicals, reaction arrows (including curved arrows), plus signs, text, tables, frames and brackets
- ACS Document 1996 style by default; other journal styles can be applied per object
- Copy / paste SMILES and MOL; open `.cdx` / `.cdxml` files
- Save As / export to OpenDraw (`.od`), CDX, CDXML, MOL, SDF, SMILES, PNG, JPEG, BMP, TIFF, SVG and PDF (images default to 300 dpi, optional transparent background)
- Offline IUPAC naming (with R/S and E/Z), formula, molecular weight, cLogP, tPSA, InChIKey and structure checks (powered by RDKit)
- Compound info: formula, molecular weight, exact mass and elemental analysis under each structure (Chinese or English), plus a mass-spec isotope pattern
- Copy into Word / Outlook: copied pictures carry the structure data, so they can be pasted back into OpenDraw for editing. On Windows, embedded objects in Word can be edited by double-clicking them (`ole/`)
- NMR prediction (1H / 13C, from nmrshiftdb2 experimental data) and mass spectra (many ion types, fine isotope structure); click a peak to highlight its atoms
- Name to structure: IUPAC / systematic names and many common names are read offline (OPSIN); CAS numbers and trade names use PubChem (online)
- Structure from picture: recognise structures in screenshots or images as editable structures (offline, MolScribe model)
- CMC equipment templates (reactors, condensers, centrifuges, formulation equipment, etc.) with ports, pipes and rotation, for simple process flow diagrams
- Search ChemicalBook for a drawn structure (online; CAS numbers from PubChem)
- Chinese UI by default, switchable to English; Chinese text in drawings
- Structure templates and one-click reaction clean-up
- Multiple pages, page setup (including slide sizes), print preview, rulers, alignment, keyboard shortcuts
- Multiple windows, automatic recovery of unsaved drawings after a crash, scroll bars, page background colour

### Getting started

**Browser:** download the repository and open `index.html` (`RDKit_minimal.js`, `rdkit-wasm.js`, `nmrdb.js`, `nmrml.js` and the `ocr/` folder must sit in the same folder).

**Desktop (development):**

```bash
npm install
npm start
```

Packaged Windows / macOS builds are on the [Releases](../../releases) page; see [CHANGELOG.md](CHANGELOG.md) for what changed.

If the Windows app closes right after launch, start it with `OpenDraw.exe --safe-mode` (turns off the GPU and sandbox). It also switches to safe mode by itself after a failed start.

### Connecting other systems (web, command line, HTTP API, MCP)

- **Web + embedding:** `OpenDraw-Web-v<version>.zip` on the Releases page is static files for any web server. Embed the editor in an ELN, LIMS or data system with an `<iframe>` and `embed/opendraw-embed.js` to put and get structures (SMILES, MOL, CDXML, CDX, PNG), names and weights. See [embed/README.md](embed/README.md).
- **Command line / HTTP API / MCP:** `OpenDraw-CLI-v<version>.zip` (Node.js 20.19+) names structures, computes formulas, weights and InChIKeys, draws pictures, converts formats and predicts NMR in batch without a window; `opendraw serve` is an HTTP API for back ends, `opendraw mcp` an MCP server for AI assistants. See [cli/README.md](cli/README.md).

### Layout

| File | Purpose |
|---|---|
| `index.html` | The whole drawing app (single file: HTML + JS + CSS) |
| `main.js`, `preload.js`, `snip.html` | Electron desktop shell (clipboard, save, print, Office embedding, screen snip for recognition) |
| `RDKit_minimal.js`, `rdkit-wasm.js` | RDKit WebAssembly build (BSD, third party) |
| `nmrdb.js`, `nmrml.js` | NMR shift tables and 1H model derived from nmrshiftdb2 (nmrshiftdb2 Database License, not MIT) |
| `nmr/` | Tools that build `nmrdb.js` / `nmrml.js`, and the table format |
| `ocr/` | Structure recognition model (MolScribe, MIT) and ONNX Runtime Web (MIT); the encoder is split into 4 parts |
| `ole/` | Windows Office embedding helper (C#, .NET Framework 4.8) |
| `cli/` | Command line, HTTP API and MCP server (Node.js); `cli/scripts/pack.sh` builds the web and CLI release zips |
| `embed/` | Helper script, example and guide for embedding the editor in other web pages |
| `opendraw.png`, `assets/icons/` | App icons (SVG, PNG, ICO, ICNS) |
| `docs/` | Documentation |

Build `ole/` with `dotnet build ole/ZMOle.csproj -c Release` (.NET SDK 8) and place `opendraw-ole.exe` in the packaged app's `resources/` folder.

### License

OpenDraw is released under the [MIT License](LICENSE). Third-party components (RDKit, Electron, MolScribe, ONNX Runtime) and the nmrshiftdb2 data keep their own licenses; see [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

OpenDraw is not affiliated with any commercial chemistry software vendor. CDX / CDXML are mentioned only as file formats for interoperability.
