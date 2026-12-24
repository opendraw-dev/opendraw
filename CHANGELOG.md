# Changelog / 更新记录

## 4.6.11 (2026-12-24)

**中文**

- 另存为（Shift+Ctrl+S）和 文件 > 导出 支持 OpenDraw（`.od`）、CDX、CDXML、MOL、SDF、SMILES、PNG、JPEG、BMP、TIFF、SVG、PDF。自带格式改名为 `.od`，旧的 `.zmd` 文件仍可打开。打开的 `.cdx` / `.cdxml` 文件按 Ctrl+S 直接按原格式保存。
- Word 嵌入：Office 嵌入组件改为纯 64 位，并把所有调用放回主线程，修好了 Word 一直“等待 OLE 操作完成”和双击无法编辑的问题。复制出去的图片里带有结构数据，贴回 OpenDraw 可继续编辑。
- 化合物信息：结构 > 加化合物信息，在结构下方写出分子式、分子量、精确质量、元素分析（中文或英文）；视图 > 化合物信息 窗口可显示质谱同位素峰图并贴到画布。
- 反应式整理：能把上下排列的反应式整理成一行；只选中一部分时，整条反应式一起整理，加号不再压到结构上。
- 选择：选择框内显示手形光标，可在框内任意位置拖动；拖框时不再把画布上的文字选成网页文字。
- 新增虚线箭头；结构模板坐标重新生成，显示双键、楔形键和杂原子。
- 侧边栏分组可折叠，切换侧边栏时绘图保持居中。
- 打印预览、多窗口、崩溃后恢复未保存的绘图。
- IUPAC 命名：取代基与以编号开头的母体之间补上连字符。
- Windows 预览版上启动崩溃时自动进入安全模式（也可用 `--safe-mode`）。

**English**

- Save As (Shift+Ctrl+S) and File > Export write OpenDraw (`.od`), CDX, CDXML, MOL, SDF, SMILES, PNG, JPEG, BMP, TIFF, SVG and PDF. The native format is now `.od`; old `.zmd` files still open. Ctrl+S on an opened `.cdx` / `.cdxml` file saves it back in that format.
- Word embedding: the Office helper is now a pure 64-bit build and handles every call on its main thread, which fixes Word hanging on "waiting for an OLE action" and double-click editing. Copied pictures carry the structure data and can be pasted back into OpenDraw for editing.
- Compound info: Structure > Add compound info writes formula, molecular weight, exact mass and elemental analysis (Chinese or English) under each structure; View > Compound info shows a mass-spec isotope pattern that can be placed on the canvas.
- Reaction clean-up lays out vertically drawn reactions in one row; with a partial selection the whole reaction is laid out, so plus signs no longer land on structures.
- Selection: hand cursor inside the selection box, drag from anywhere inside it; drag-selecting no longer highlights canvas text as page text.
- New dashed arrow; template coordinates regenerated with double bonds, wedges and heteroatom labels.
- Collapsible side-panel sections; the drawing stays centred when the side panel is toggled.
- Print preview, multiple windows, recovery of unsaved drawings after a crash.
- IUPAC names: hyphen added between a substituent and a parent name that starts with a locant.
- Automatic safe mode after a failed start on Windows preview builds (or start with `--safe-mode`).

## 4.5.2 (2026-12-16)

First open-source release. / 首个开源版本。
