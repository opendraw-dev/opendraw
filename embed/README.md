# 把 OpenDraw 编辑器嵌入你的网页 / Embedding the OpenDraw editor

**[中文](#中文) | [English](#english)**

## 中文

OpenDraw 网页版是纯静态文件，可以放在任何网页服务器上（IIS、nginx、Apache、Tomcat 的静态目录，或 `opendraw serve`），再用 `<iframe>` 嵌进 ELN、LIMS、CMC 数据管理系统等网页系统。你的页面可以放入结构、读出结构（SMILES、MOL、CDXML、CDX、PNG、SVG）和名称 / 分子式 / 分子量，用户每次修改都会通知你的页面。

### 1. 部署

把网页版发布包 `OpenDraw-Web-v<版本>.zip` 解压到网页服务器的一个目录，例如 `/opendraw/`。`index.html`、`RDKit_minimal.js`、`rdkit-wasm.js`、`nmrdb.js`、`nmrml.js`、`ocr/` 要在同一个目录。打开 `https://你的服务器/opendraw/embed/example.html` 可以看到示例。

服务器需要能发送 `.wasm`（`application/wasm`）和 `.onnx`、`.mjs` 文件；IIS 默认可能没有这些 MIME 类型，需要在“MIME 类型”里加上。所有计算都在用户的浏览器里完成，不需要后台程序，也不联网（“按结构搜索”一类功能除外）。

### 2. 用帮助脚本嵌入（推荐）

```html
<div id="editor" style="height:560px"></div>
<script src="/opendraw/embed/opendraw-embed.js"></script>
<script>
  OpenDraw.embed('#editor', { src: '/opendraw/index.html', smiles: 'CCO', lang: 'zh' }).then((ed) => {
    ed.on('change', async () => {
      const info = await ed.getInfo();          // {name, formula, molecularWeight, exactMass, smiles, inchi, inchikey, components}
      document.querySelector('#mw').value = info ? info.molecularWeight : '';
    });
    document.querySelector('#save').onclick = async () => {
      const mol = await ed.getStructure('mol');  // 存进你的数据库
      const png = await ed.getStructure('png');  // data:image/png;base64,...（300 dpi，带结构数据，可贴回 OpenDraw 编辑）
    };
  });
</script>
```

| 方法 | 说明 |
|---|---|
| `setStructure(s)` | 替换当前结构。`s` 可以是 SMILES（多行 = 多个结构）、InChI、MOL（V2000 / V3000）、CDXML、OpenDraw 文档（JSON 文本），或 `{base64: '...'}` 表示 .cdx 文件 / OpenDraw 的 PNG。读不了时报错，原结构保留 |
| `addStructure(s)` | 在现有结构旁边再加一个 |
| `getStructure(fmt)` | `smiles`、`mol`、`sdf`、`cdxml`、`cdx`（base64）、`od`（OpenDraw 文档，保存后可原样放回）、`svg`、`png`（data URL）、`inchi`、`inchikey` |
| `getInfo()` | 名称、分子式、分子量、精确质量、SMILES、InChI、InChIKey；空白时为 `null` |
| `clear()` / `fit()` | 清空 / 缩放到合适大小 |
| `setLang('zh' \| 'en')` | 界面语言 |
| `on('change', f)` | 用户改动结构后（松开鼠标约 0.3 秒）调用 `f` |
| `destroy()` | 移除编辑器 |

要保存“原样可再编辑”的内容，建议同时存 `od`（或 `cdxml`）和 `mol` / `smiles`：前者保留排版、文字、箭头，后者给数据库检索用。

### 3. 不用帮助脚本（postMessage）

iframe 地址：`/opendraw/index.html?embed=1&lang=zh&smiles=<URL 编码的 SMILES>&origin=<你的页面的 origin>`

- 发给编辑器：`iframe.contentWindow.postMessage({type:'opendraw', id:'1', cmd:'getStructure', args:{format:'mol'}}, '*')`
- 编辑器回复：`{type:'opendraw:reply', id:'1', ok:true, result:'...'}` 或 `{ok:false, error:'...'}`
- 编辑器事件：`{type:'opendraw:ready', version}`（可以开始调用）、`{type:'opendraw:change'}`（用户改了结构）
- `cmd` 与上表方法同名：`setStructure`、`addStructure`、`getStructure`、`getInfo`、`clear`、`fit`、`setLang`

`embed=1` 时编辑器不显示示例结构、不弹“恢复未保存的绘图”、不在浏览器里留自动保存记录。`origin=` 指定后，编辑器只接受和回复这个来源的消息。

### 4. 后台批量

不需要界面、要在服务器上批量生成结构图、名称、分子量时，用命令行 / HTTP 接口：见 [cli/README.md](../cli/README.md)。`opendraw serve` 也同时提供这个网页编辑器。

---

## English

The web version is static files. Put the `OpenDraw-Web-v<version>.zip` contents on any web server (e.g. under `/opendraw/`), then embed it with an iframe.

```html
<div id="editor" style="height:560px"></div>
<script src="/opendraw/embed/opendraw-embed.js"></script>
<script>
  OpenDraw.embed('#editor', { src: '/opendraw/index.html', smiles: 'CCO', lang: 'en' }).then((ed) => {
    ed.on('change', async () => console.log(await ed.getInfo()));
    // ed.setStructure(molOrSmilesOrCdxml), ed.getStructure('mol' | 'smiles' | 'cdxml' | 'cdx' | 'od' | 'svg' | 'png' | 'inchi' | 'inchikey')
  });
</script>
```

Without the helper: load `index.html?embed=1[&lang=en][&smiles=...][&origin=https://your.site]`, send `{type:'opendraw', id, cmd, args}` with `postMessage`, and read `{type:'opendraw:reply', id, ok, result | error}`. Events: `opendraw:ready`, `opendraw:change`. Commands: `setStructure {structure}`, `addStructure {structure}`, `getStructure {format}`, `getInfo`, `clear`, `fit`, `setLang {lang}`. The server must serve `.wasm` as `application/wasm`. Everything runs in the browser; no back end is needed. For server-side batch work see `cli/README.md`.
