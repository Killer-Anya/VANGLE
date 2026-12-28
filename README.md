# VANGLE · V1

排球动作分析与训练回顾。截取一次扣球、发球、拦网或接一传，点选球员，慢放对照原片与可旋转的三维骨架。

![VANGLE V1 首页](preview.png)

## 体验示例

使用 Node.js 22.13 或更高版本。从项目目录运行以下命令，打开终端显示的本机地址，选择「查看示例」。

```sh
npm ci
npm run dev
```

公开示例只包含球员 27 号的骨架坐标与时间数据。原视频及声音不对外发布。

## 分析自己的视频

先用 Python 3.11 安装模型转换依赖，再下载并校验模型。首次准备需要联网。以下命令适用于 macOS 和 Linux。

```sh
python3 -m venv .scratch/pose-venv
source .scratch/pose-venv/bin/activate
python3 -m pip install ai-edge-litert==2.5.0 numpy flatbuffers
npm run models
npm run dev
```

选取一段动作，点选片头球员的胸腹部，再输入球衣号码。模型在浏览器内运行，号码用于归档。原片和分析记录保存在本机浏览器中。清除站点数据前请备份。可选 AI 服务需要另行配置。

单机位三维角度为估计值。遮挡、运动模糊或球员交叉时可能丢点或跟错人。无法确认身份时会中断跟踪。当前未提供标准动作评分。

## 开发

- 运行 `npm run check` 进行单元测试、服务端测试及生产构建。
- 运行 `npx playwright install chromium` 和 `npm run test:e2e` 验证浏览器交互。需要私人视频的测试在缺少素材时自动跳过。
- [模型说明](MODEL.md) · [第三方许可](THIRD_PARTY_LICENSES.md) · [MIT](LICENSE)
