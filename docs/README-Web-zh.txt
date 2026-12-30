OpenDraw 化学绘图（网页版 v4.8.0）
=================================

这是 OpenDraw 的网页版，全部是静态文件，不需要安装，不需要后台程序，计算都在浏览器里完成。

单机使用
  解压后双击 index.html，用 Chrome 或 Edge 打开即可画图、命名、算分子量、预测 NMR。
  注意：直接双击打开时“识图”（从图片识别结构）用不了，因为浏览器不允许网页从本机读取模型文件；
  放到网页服务器上（见下）就可以用。
  3D 显示与能量最小化（工具栏“3D”）在网页版可用 MMFF94 / MMFF94s / MMFF94s+ 和 UFF 力场；
  半经验方法（GFN-xTB、PM7 等）需要 Windows 或 Mac 桌面版。

放到网页服务器（团队共用、嵌入其他系统）
  1. 把整个文件夹复制到网页服务器（IIS、nginx、Apache 等）的一个目录，例如 /opendraw/。
     index.html、RDKit_minimal.js、rdkit-wasm.js、nmrdb.js、nmrml.js 以及 ocr、3d 文件夹必须在同一个目录。
  2. 服务器要能发送 .wasm（MIME 类型 application/wasm）、.mjs（text/javascript）和 .onnx（application/octet-stream）文件。
     IIS 默认没有这几个类型，需要在“MIME 类型”里添加。
  3. 浏览器打开 https://你的服务器/opendraw/ 即可使用。

嵌入 ELN、LIMS、CMC 数据管理等网页系统
  用 iframe 把编辑器放进你的页面，通过 embed/opendraw-embed.js 放入、读出结构（SMILES、MOL、CDXML、CDX、PNG、SVG）
  和名称、分子式、分子量，用户修改时会通知你的页面。
  说明：README-embed.md；示例：https://你的服务器/opendraw/embed/example.html

后台批量（不要界面）
  要在服务器上批量生成结构图、名称、分子量，或提供 HTTP 接口、MCP 接口，请下载 OpenDraw-CLI 发布包。

不需要识图时可以删掉 ocr 文件夹（约 120 MB），其他功能不受影响。

许可：OpenDraw 为 MIT 许可；RDKit、MolScribe、ONNX Runtime Web、nmrshiftdb2 数据、OpenChemLib、3Dmol.js 等第三方部分见 THIRD_PARTY_NOTICES.txt。
源代码和更新：https://github.com/opendraw-dev/opendraw
