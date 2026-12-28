# VANGLE 的 16 点模型

本机使用 Google MediaPipe Pose Landmarker float16 权重，经预测层裁剪后由 LiteRT.js 2.6.0 的 WASM CPU 后端执行。没有重新训练。视频中的目标由用户点选，球衣号只供归档。

## 数据路径

1. 初始化时用 224 × 224 的定位器在点选处附近找候选人，再按躯干位置选择。锁定后优先使用上一时刻的裁区预测，必要时再调用定位器。身体模型每次读取 256 × 256 RGB，采样频率默认 12 Hz。
2. 原始模型的图像输出有 39 个位置，官方流程取前 33 个身体点及两个跟踪参考位置。裁剪脚本直接切掉卷积核和偏置中的多余输出通道，按依赖关系移除分割掩膜支路，重建算子、张量和缓冲区表。可核对 [原始定位流程](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/tasks/cc/vision/pose_detector/pose_detector_graph.cc) 和 [原始姿态解码流程](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/tasks/cc/vision/pose_landmarker/pose_landmarks_detector_graph.cc)。
3. 新模型的图像输出有 84 个数，其中 16 × 5 对应位置、可见性与存在性，另外 4 个数是用于定位下一裁区的两组平面坐标。空间输出为 16 × 3。另有一个人体存在概率。Lite 的热图为 64 × 64 × 2，只精修左右腕的图像位置。Standard 和 Precision 使用 16 通道热图。三档都不做面部或手指定位。热图不会直接修改模型输出的空间坐标。
4. 记录按左右肩、左右肘、左右腕、左右髋、左右膝、左右踝、左右脚跟、左右前脚掌、髋中心保存。第 17 点是双髋中点。内部语义索引沿用旧编号 11–16 和 23–32，索引 33 专用于派生髋中心。旧记录仍可读。新记录的图像和空间数组均只有 17 项。
5. 单目 3D 使用相邻骨段的向量夹角。任一必要点置信低于 0.5、几何退化、不可见或被排除时，角度留空。只有两侧肩髋在平面、空间都满足孤立翻转条件时才调整左右标签。回放的平滑与骨长约束只作用于显示。
6. 遮挡时使用躯干形状、速度和短时间内的球衣外观变化作保守检查。仅在内存中暂留最多十块 18 × 18 像素的球衣区域。失去跟踪或疑似换人后保留缺失区间并排除整段趋势。无法保证识别每一次串人，起点选错也不会由号码自动纠正。暂停后重新打开不会保存用于比较的像素。
7. 训练变化展示同号码、称呼与动作下的关节峰值，有效覆盖至少 50% 且至少有 3 次有效测量。标准库留空。

## 复建与复测

现有权重可直接运行。缺少权重时，使用 Python 3.11 环境执行下列命令。原始 .task 位于 .scratch/pose-source/，不会打包。模型来源及校验值见 config/model-sources.json，衍生文件配置见 config/models.json。

```bash
npm install
python3 -m venv .scratch/pose-venv
source .scratch/pose-venv/bin/activate
python3 -m pip install ai-edge-litert==2.5.0 flatbuffers numpy opencv-python
npm run models -- --rebuild
npm run check
npm run test:e2e
```

公开示例包含 27 号四段动作的骨架与时间数据。原片不随库分发。选人后加入双向图像块匹配、短时左右反转校验、连续轨迹拟合。低置信度区间会留空。
