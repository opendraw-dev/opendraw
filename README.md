<img src="assets/icons/opendraw.svg" width="72" alt="OpenDraw logo">

# OpenDraw 化学绘图

**[中文](#中文) | [English](#english)**

---

## 中文

OpenDraw 是一个免费、开源、可离线使用的化学结构绘图软件，面向日常化学、药物研发和 CMC 工作。它可以作为桌面程序（Windows / macOS，基于 Electron）运行，也可以直接在浏览器里打开 `index.html` 使用。

### 主要功能

- 绘制结构式：键、环、链、原子标签、立体键、电荷、自由基、反应箭头（含弯曲箭头）、加号、文字、表格、框和括号
- 默认使用 ACS Document 1996 样式，也可以给单个对象套用其他期刊样式
- 复制 / 粘贴 SMILES、MOL；导出 PNG、SVG、PDF、CDXML；打开 `.cdx` / `.cdxml` 文件
- 离线 IUPAC 命名（含 R/S、E/Z）、分子式、分子量、cLogP、tPSA、InChIKey、结构检查（基于 RDKit）
- 复制到 Word / Outlook：PNG 里带有结构数据，可以贴回 OpenDraw 继续编辑；Windows 上还支持在 Office 里双击嵌入对象编辑（`ole/`，尚在测试）
- CMC 设备模板（反应釜、离心机等），用于简单的工艺流程图
- 中文界面（默认），可切换英文；支持中文文字标注
- 多页、页面设置、打印、标尺、对齐、快捷键

### 使用

**浏览器：** 下载本仓库，双击 `index.html` 即可（`RDKit_minimal.js` 和 `rdkit-wasm.js` 必须和它放在同一个文件夹）。

**桌面版（开发运行）：**

```bash
npm install
npm start
```

已打包的 Windows / macOS 版本会发布在 [Releases](../../releases) 页面。如果 Windows 版一打开就闪退，可用 `OpenDraw.exe --safe-mode` 启动（关闭 GPU 和沙盒）；上次启动失败时程序也会自动进入安全模式。Windows 安装说明见 [docs/INSTALL-Windows-zh.txt](docs/INSTALL-Windows-zh.txt)。

### 目录结构

| 文件 | 说明 |
|---|---|
| `index.html` | 整个绘图程序（单文件，HTML + JS + CSS） |
| `main.js`, `preload.js` | Electron 桌面外壳（剪贴板、保存、打印、Office 嵌入） |
| `RDKit_minimal.js`, `rdkit-wasm.js` | RDKit WebAssembly 版（BSD 许可，第三方） |
| `ole/` | Windows Office 嵌入辅助程序（C#，.NET Framework 4.8） |
| `opendraw.png`, `assets/icons/` | 程序图标（SVG、PNG、ICO、ICNS） |
| `docs/` | 说明文档 |

编译 `ole/`：`dotnet build ole/ZMOle.csproj -c Release`（需要 .NET SDK 8），把生成的 `opendraw-ole.exe` 放到打包后程序的 `resources/` 文件夹。

### 许可

OpenDraw 采用 [MIT 许可](LICENSE)。第三方组件（RDKit、Electron 等）的许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。

本项目与任何商业化学软件厂商无关。CDX / CDXML 仅作为文件格式提及，以便互通。

---

## English

OpenDraw is a free, open-source, offline chemical structure drawing app for everyday chemistry, drug discovery and CMC work. It runs as a desktop app (Windows / macOS, built on Electron) or directly in a browser by opening `index.html`.

### Features

- Draw structures: bonds, rings, chains, atom labels, stereo bonds, charges, radicals, reaction arrows (including curved arrows), plus signs, text, tables, frames and brackets
- ACS Document 1996 style by default; other journal styles can be applied per object
- Copy / paste SMILES and MOL; export PNG, SVG, PDF and CDXML; open `.cdx` / `.cdxml` files
- Offline IUPAC naming (with R/S and E/Z), formula, molecular weight, cLogP, tPSA, InChIKey and structure checks (powered by RDKit)
- Copy into Word / Outlook: exported PNGs carry the structure data, so they can be pasted back into OpenDraw for editing. On Windows, double-click editing of embedded Office objects is available via `ole/` (experimental)
- CMC equipment templates (reactors, centrifuges, etc.) for simple process flow diagrams
- Chinese UI by default, switchable to English; Chinese text in drawings
- Multiple pages, page setup, printing, rulers, alignment, keyboard shortcuts

### Getting started

**Browser:** download the repository and open `index.html` (`RDKit_minimal.js` and `rdkit-wasm.js` must sit in the same folder).

**Desktop (development):**

```bash
npm install
npm start
```

Packaged Windows / macOS builds are published on the [Releases](../../releases) page.

If the Windows app closes right after launch, start it with `OpenDraw.exe --safe-mode` (turns off the GPU and sandbox). It also switches to safe mode by itself after a failed start.

### Layout

| File | Purpose |
|---|---|
| `index.html` | The whole drawing app (single file: HTML + JS + CSS) |
| `main.js`, `preload.js` | Electron desktop shell (clipboard, save, print, Office embedding) |
| `RDKit_minimal.js`, `rdkit-wasm.js` | RDKit WebAssembly build (BSD, third party) |
| `ole/` | Windows Office embedding helper (C#, .NET Framework 4.8) |
| `opendraw.png`, `assets/icons/` | App icons (SVG, PNG, ICO, ICNS) |
| `docs/` | Documentation |

Build `ole/` with `dotnet build ole/ZMOle.csproj -c Release` (.NET SDK 8) and place `opendraw-ole.exe` in the packaged app's `resources/` folder.

### License

OpenDraw is released under the [MIT License](LICENSE). Third-party components (RDKit, Electron, etc.) keep their own licenses; see [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

OpenDraw is not affiliated with any commercial chemistry software vendor. CDX / CDXML are mentioned only as file formats for interoperability.
