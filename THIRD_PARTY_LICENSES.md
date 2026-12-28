# THIRD_PARTY_LICENSES · 第三方许可与素材清单

更新：2026-12-22。本文件是清单与提示，不是法律意见；正式发布前请由权利人/合格专业人员复核并随分发附带适用许可证全文。

## 1. npm 直接依赖（版本以 `package-lock.json` 为准）

以下 license 字段读取自本机 `node_modules/<package>/package.json`：

| 包 | 版本 | 许可证 | 用途 |
|---|---|---|---|
| `@litertjs/core` | 2.6.0 | Apache-2.0 | 浏览器端 Pose Landmarker WASM 运行时 |
| `react` | 19.3.1 | MIT | UI |
| `react-dom` | 19.3.1 | MIT | UI |
| `react-router` | 7.18.8 | MIT | 路由（react-router-dom 依赖） |
| `react-router-dom` | 7.18.8 | MIT | 路由 |
| `@playwright/test` | 1.66.1 | Apache-2.0 | 开发/端到端测试（不进入运行产物的业务依赖） |
| `@types/node` | 24.19.5 | MIT | 类型定义（开发） |
| `@types/react` | 19.3.4 | MIT | 类型定义（开发） |
| `@types/react-dom` | 19.3.0 | MIT | 类型定义（开发） |
| `@vitejs/plugin-react` | 6.3.1 | MIT | 构建（开发） |
| `typescript` | 5.9.3 | Apache-2.0 | 类型检查/构建（开发） |
| `vite` | 8.4.5 | MIT | 构建/开发服务器 |
| `vitest` | 5.1.2 | MIT | 单元测试（开发） |

传递依赖各自的许可证在 `node_modules/**/LICENSE*`、`NOTICE*` 以及 `package-lock.json` 中；未逐一列出。分发生产包前应运行许可证扫描器并附上适用的 notices 全文。测试浏览器（Playwright Chromium / Chrome Headless Shell）仅为开发测试工具，不在应用运行时产物内。

## 2. 姿态权重与运行时

- 来源见 `config/model-sources.json` 中的 Google MediaPipe Pose Landmarker float16 三档下载地址与校验值。修改版由 `scripts/compact-pose.py` 生成，裁剪预测层与无用分支，未重新训练。定位器来自原始模型包。衍生权重的哈希见 `config/models.json`。商业分发前需复核权重许可及署名要求。
- LiteRT.js 2.6.0 的 WASM 与 JS 文件来自 `@litertjs/core/wasm`，按 Apache-2.0 使用。Inter 字体使用 SIL Open Font License，见 `public/fonts/Inter-LICENSE.txt`。

## 3. 视觉和演示

首页使用自行绘制的 SVG。演示从指定的 27 号个人训练录像中提取运动数据，不含原视频、声轨、人物照片、姓名及路径。本版本获准公开示例骨架与时间数据。旧摄影素材没有进入构建。

## 4. 教学素材 / 知识库

本版仅收录星名トレーニングスタジオ课程的公开元数据、来源链接与独立索引摘要，不分发课程视频、截图或私人素材。

## 5. 字体、图标与原创设计

- 字体使用随包附带许可的 Inter 和系统中文字体。
- 图标由 VANGLE 球形标志绘制，封面使用分区弧线、橙色和排线。
- Blog 仅用于参考组件风格和字体。本站的动作分析流程与封面独立设计。

## 6. 开发/工具依赖（不进入运行时）

- Python 3.11 标准库用于 `tools/knowledge-builder/build_manifest.py` 与本地图片/对比度验证；OpenCV (`cv2`) 可选，仅用于元数据探测（未列为 Python 依赖清单；运行该工具时自带/自装）。Pillow 仅用于本地 compress/取色，未打包进发布产物。OpenCV 默认 Apache-2.0；Pillow HPND；NumPy BSD-3-Clause（请以各包安装时许可证为准）。
- `avconvert`（macOS 系统工具）用于生成私有 6 秒测试片段；不随包分发。

## 7. 商标 / 无隶属

文中出现的第三方名称（星名トレーニングスタジオ、YouTube、DeepSeek、OpenAI、Google/Gemini、Anthropic/Claude、Playwright 等）仅作事实指称与来源说明；不表示赞助、合作、认证或代言。VANGLE 球解是独立项目，与任何排球协会、俱乐部、品牌、教练或视频作者无隶属关系。
