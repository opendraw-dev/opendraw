# Changelog / 更新记录

## 4.8.0 (2026-12-30)

**中文**

- 新增 3D 显示与能量最小化：主工具栏“3D”按钮（或 视图 > 3D 显示与能量最小化，Alt+3，右键菜单“3D 显示”）打开浮动 3D 窗口。
  - 显示：球棍、棒状、线框、空间填充；显示 / 隐藏氢原子、原子标签；旋转、缩放、平移、自动旋转。
  - 测量：依次点 2 / 3 / 4 个原子测键长、键角、二面角。
  - 立体化学按 2D 楔形键生成；2D 结构修改后 3D 自动刷新。
  - 能量计算方法：MMFF94、MMFF94s、MMFF94s+（OpenChemLib）、UFF（OpenDraw 自己实现，优化算法可选 L-BFGS / 共轭梯度 / 最速下降）——网页版和桌面版都能用；
    桌面版另有 GFN-FF、GFN0-xTB、GFN1-xTB、GFN2-xTB（内置 xtb 6.8.0，优化器 ANCopt / L-BFGS / FIRE）和 PM7、PM6、PM6-D3H4、AM1、RM1、PM3、MNDO（内置 MOPAC 23.3.0，优化器 EF / BFGS / L-BFGS），
    可选溶剂（水、甲醇、乙醇、乙腈、DMSO、氯仿、二氯甲烷、甲苯、THF、丙酮；xtb 用 ALPB，MOPAC 用 COSMO），给出偶极矩、HOMO / LUMO、原子电荷、生成热。
  - 构象搜索：系统、随机、“可能构象”随机、自适应随机，可按 60° 步长；可设构象数上限和能量窗口；收敛精度粗略 / 普通 / 严格 / 极严格。
  - 结果对比表：同一分子用不同方法计算，并排列出能量、用时、迭代次数和与第一次结果的 RMSD，可复制到 Excel。
  - 导出：3D MOL、SDF（全部构象）、XYZ、PDB，PNG 图片，复制图片，把 3D 图贴到页面。
  - 计算在后台线程运行，界面不卡；可随时停止。
- 能量数值与 Chem3D 的 MM2 不能直接比较。MMFF94 和 UFF 能量已与 RDKit 逐一核对（22 个常见药物）。

**English**

- New 3D view and energy minimization: the "3D" toolbar button (also View > 3D view and energy minimization, Alt+3, or the context menu) opens a floating 3D window.
  - Ball and stick, stick, wire and space-filling styles; hydrogens and atom labels on/off; rotate, zoom, pan, spin.
  - Click 2, 3 or 4 atoms to measure distances, angles and dihedrals.
  - Stereochemistry comes from the 2D wedges; the 3D model follows 2D edits.
  - Methods: MMFF94, MMFF94s, MMFF94s+ (OpenChemLib) and UFF (OpenDraw's own code, with L-BFGS, conjugate gradient or steepest descent) on web and desktop;
    desktop apps also bundle xtb 6.8.0 (GFN-FF, GFN0/1/2-xTB; ANCopt, L-BFGS, FIRE) and MOPAC 23.3.0 (PM7, PM6, PM6-D3H4, AM1, RM1, PM3, MNDO; EF, BFGS, L-BFGS),
    with implicit solvents (ALPB for xtb, COSMO for MOPAC), dipole, HOMO/LUMO, charges and heat of formation.
  - Conformer search (systematic, random, likely-random, adaptive, optional 60° steps) with a conformer cap, an energy window and four convergence levels.
  - Comparison table of energies, times, iterations and RMSD across methods (copy to a spreadsheet).
  - Export 3D MOL, multi-conformer SDF, XYZ, PDB, PNG, copy the picture or paste it onto the page.
  - Calculations run in a background worker and can be stopped.
- Energies are not comparable with MM2 values from other programs. MMFF94 and UFF energies were checked against RDKit on 22 common drugs.

## 4.7.3 (2026-12-26)

**中文**

- 网页版发布包（`OpenDraw-Web`）：静态文件，放到网页服务器即可共用；可以用 iframe 嵌入其他网页系统（`embed/opendraw-embed.js`，放入 / 读出结构、名称、分子量，修改时通知页面）。网址加 `?embed=1` 进入嵌入模式。
- 命令行 / HTTP 接口 / MCP 服务器（`OpenDraw-CLI`，`cli/`）：不开窗口批量生成名称、分子式、分子量、InChIKey、结构图（PNG / SVG），格式转换（MOL、SDF、SMILES、CDXML、CDX），NMR 预测；结果与编辑器一致。
- 修复（网页版和 Windows / Mac 桌面版）：另存为 .smi 时 SMILES 为空、另存为 .sdf 时缺少 SMILES 和分子式字段。Windows 程序文件的版本信息也更新为 4.7.3（之前显示 4.6.11）。

**English**

- Web package (`OpenDraw-Web`): static files for any web server; embed the editor in other web systems with an iframe (`embed/opendraw-embed.js`: set/get structures, names and weights, change events). `?embed=1` turns on embed mode.
- Command line / HTTP API / MCP server (`OpenDraw-CLI`, `cli/`): names, formulas, weights, InChIKeys, pictures (PNG/SVG), format conversion (MOL, SDF, SMILES, CDXML, CDX) and NMR prediction in batch without a window, matching the editor.
- Fixed (web and Windows / Mac desktop): Save As .smi wrote empty SMILES, and Save As .sdf left out the SMILES and formula fields. The Windows exe version info now says 4.7.3 (it showed 4.6.11).

## 4.7.2 (2026-12-25)

**中文**

- 打开 .cdx：能打开其他化学绘图软件较新版本保存的 .cdx 文件（UTF-8 文字和样式、聚合物括号配对、单原子标签按原样保留）。
- Mac 安装包签名修复：之前的 Mac 版可能提示“已损坏，无法打开”，4.7.2 已修好。

**English**

- Opening .cdx: files saved by newer versions of other chemistry drawing programs now open (UTF-8 label text with style runs, polymer bracket pairing, single-atom labels kept as typed).
- Mac packages are now signed correctly; earlier Mac builds could be reported as "damaged".

## 4.7.1 (2026-12-25)

**中文**

- 箭头：拖动箭头的一端，另一端保持不动；按住 Shift 角度按 15° 对齐。
- 工艺流程图工具：操作步骤框、IPC 判断（菱形）、物料框、参数 / 标准框、随框移动的连接线（自动标“合格 / 不合格”）、洁净区阴影框、一键整理，以及示例流程图。
- NMR：1H 预测改用新模型（基于 nmrshiftdb2 数据训练）；谱图窗口注明结果是预测值。
- Mac 安装包重新签名（12 月 25 日更新）：之前下载的 Mac 版可能提示“已损坏”，请重新下载。
- IUPAC 命名：采用 IUPAC 2013 风格；支持含磷化合物、季铵盐、磺酸酯；带同位素标记的结构不再给出错误名称（改为不命名）。

**English**

- Arrows: dragging one end keeps the other end in place; hold Shift to snap the angle in 15° steps.
- Process flow-chart tools: step boxes, IPC decision diamonds, material and parameter boxes, connectors that follow the boxes (auto-labelled pass / fail), hatched clean-room frames, one-click tidy, and a built-in example.
- NMR: new 1H prediction model trained on nmrshiftdb2 data; the spectrum window states that the spectra are predictions.
- Mac packages re-signed (updated 25 Dec): earlier Mac downloads could be reported as "damaged"; please download again.
- IUPAC names: IUPAC 2013 style; phosphorus compounds, quaternary ammonium salts and sulfonate esters; structures with isotope labels get no name rather than a wrong one.

## 4.7.0 (2026-12-25)

**中文**

- 识图：工具栏“识图”按钮（或 结构 > 识图），从截图或图片识别结构式（含立体化学），变成可编辑结构；桌面版点按钮后 OpenDraw 窗口自动隐藏，直接框选屏幕区域识别；网页版先截图再粘贴。离线运行，第一次使用时加载模型。
- NMR 预测：视图 > 谱图预测，1H / 13C 预测谱图，可缩放；点峰或表格行会在结构上高亮对应原子；位移可标到结构上或复制成文字。数据来自 nmrshiftdb2。
- 质谱：18 种离子（[M+H]+、[M+Na]+、[M-H]- 等）、同位素精细结构、可选分辨率，可贴到画布。
- CB 搜索：选中化合物点工具栏“CB 搜索”，按 CAS 号或名称打开 ChemicalBook 搜索（需联网）。
- 工艺流程图：新增冷凝器和制剂设备（喷雾干燥、热熔挤出、湿法制粒、流化床、整粒、总混、压片、胶囊填充、包衣、干法制粒、装瓶、泡罩、装盒）；设备有投料口、蒸馏口、底阀等接口，可用管线连接，移动设备时管线自动重排；设备可旋转（立式 / 卧式），拖动时自动对齐。
- 右键菜单太长时可折叠、可滚动，不再超出屏幕。
- 画布右侧和下方有滚动条；可改页面背景色（可选是否用于导出和打印）。
- 浮动窗口不会再被右侧面板挡住。
- 修复：自动保存的绘图里有管线时，重新打开网页会变成空白。

**English**

- Structure from picture: the toolbar button 识图 (or Structure > 识图) turns a screenshot or image of a structure, stereochemistry included, into an editable structure. On the desktop, OpenDraw hides itself so you can snip any part of the screen; on the web, take a screenshot and paste it. Runs offline; the model loads on first use.
- NMR prediction: View > Spectrum prediction shows zoomable 1H / 13C spectra; clicking a peak or table row highlights its atoms; shifts can be written onto the structure or copied as text. Data from nmrshiftdb2.
- Mass spectra: 18 ion types ([M+H]+, [M+Na]+, [M-H]-, …), fine isotope structure, selectable resolution, can be placed on the canvas.
- CB search: select a compound and click "CB 搜索" to search ChemicalBook by CAS number or name (online).
- Process flow diagrams: new condenser and formulation equipment (spray dryer, hot-melt extruder, wet granulator, fluid bed, cone mill, bin blender, tablet press, capsule filler, coating pan, roller compactor, bottler, blister, cartoner); equipment has ports (charging port, distillation outlet, bottom valve, …) joined by pipes that reroute when equipment moves; equipment can be rotated (vertical / horizontal) and snaps into alignment while dragging.
- Long context menus fold and scroll instead of running off the screen.
- Scroll bars on the right and bottom of the canvas; page background colour (optionally used for export and print).
- Floating windows are no longer hidden under the side panel.
- Fixed: the web page went blank on reload when the autosaved drawing contained pipes.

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
