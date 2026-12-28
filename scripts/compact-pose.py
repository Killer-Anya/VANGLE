"""VANGLE derivatives of Google's Pose Landmarker weights. No retraining.
Rebuild: python3 -m pip install ai-edge-litert==2.5.0 numpy flatbuffers
         npm run models
Only the prediction heads are sliced. Remove all operations exclusive to
the unneeded segmentation mask and, in fast mode, spatial heat map.
"""

import hashlib
import json
import zipfile
from pathlib import Path
import flatbuffers
import numpy as np
from ai_edge_litert import schema_py_generated as t

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/models/pose"
SOURCE = ROOT / ".scratch/pose-source"
BODY = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]


def decode(blob):
    return t.ModelT.InitFromObj(t.Model.GetRootAsModel(blob, 0))


def macs(blob):
    model = decode(blob)
    graph = model.subgraphs[0]
    count = 0
    for op in graph.operators:
        code = model.operatorCodes[op.opcodeIndex].builtinCode
        if code in (t.BuiltinOperator.CONV_2D, t.BuiltinOperator.DEPTHWISE_CONV_2D):
            _, h, w, c = graph.tensors[op.inputs[1]].shape
            count += (
                int(np.prod(graph.tensors[op.outputs[0]].shape))
                * int(h * w)
                * (int(c) if code == t.BuiltinOperator.CONV_2D else 1)
            )
    return count


def compact(blob, ids=BODY, heat=False):
    model = decode(blob)
    g = model.subgraphs[0]
    assert len(g.outputs) == 5 and not model.signatureDefs
    producers = {i: op for op in g.operators for i in op.outputs}
    op_code = lambda op: model.operatorCodes[op.opcodeIndex].builtinCode

    def cut(index, channels):
        op = producers[index]
        if op_code(op) == t.BuiltinOperator.RESHAPE:
            op = producers[op.inputs[0]]  # 1x1 spatial output, avoid reshape entirely
        assert op_code(op) == t.BuiltinOperator.CONV_2D
        for idx in op.inputs[1:]:
            deq = producers[idx]
            assert op_code(deq) == t.BuiltinOperator.DEQUANTIZE
            tensor = g.tensors[deq.inputs[0]]
            assert tensor.type == t.TensorType.FLOAT16 and not tensor.sparsity
            weights = model.buffers[tensor.buffer]
            sliced = weights.data.view("<f2").reshape(tensor.shape)[channels]
            weights.data = sliced.reshape(-1).view("u1")
            for shape in (tensor, g.tensors[idx]):
                shape.shape = list(sliced.shape)
        result = g.tensors[op.outputs[0]]
        result.shape = [*result.shape[:-1], len(channels)]
        return op.outputs[0]

    # The final four scalars are two virtual crop anchors (xy only).
    image = cut(
        g.outputs[0], [5 * i + k for i in ids for k in range(5)] + [165, 166, 170, 171]
    )
    world = cut(g.outputs[4], [3 * i + k for i in ids for k in range(3)])
    outputs = [image, g.outputs[1], world]
    if heat:
        # Lite keeps spatial refinement only at the two wrist channels.
        outputs.append(cut(g.outputs[3], [15, 16] if heat == "wrists" else ids))
    live = set(outputs)
    ops = []
    for op in reversed(g.operators):
        if any(i in live for i in op.outputs):
            ops.append(op)
            live.update(i for i in op.inputs if i >= 0)
            live.update(op.outputs)
    g.operators = ops[::-1]
    # Drop dead tensors, compressed weights and outdated task metadata.
    table = {old: new for new, old in enumerate(sorted(live))}
    remap = lambda arr: [table[i] if i >= 0 else -1 for i in arr]
    g.outputs, g.inputs = remap(outputs), remap(g.inputs)
    g.tensors = [g.tensors[i] for i in sorted(live)]
    for op in g.operators:
        op.inputs, op.outputs = remap(op.inputs), remap(op.outputs)
        assert op.intermediates is None or not len(op.intermediates)
    buffers = sorted({0} | {v.buffer for v in g.tensors})
    model.buffers = [model.buffers[i] for i in buffers]
    lookup = {old: new for new, old in enumerate(buffers)}
    for v in g.tensors:
        v.buffer = lookup[v.buffer]
    model.metadata = model.metadataBuffer = None
    model.description = b"Google MediaPipe Pose Landmarker / modified by VANGLE (subset prediction heads, no masks)"
    b = flatbuffers.Builder(0)
    b.Finish(model.Pack(b), file_identifier=b"TFL3")
    return bytes(b.Output())


def main():
    config = json.loads((ROOT / "config/model-sources.json").read_text())
    config["schemaVersion"] = 2
    config["note"] = (
        "VANGLE · MediaPipe 派生权重，保留 16 个身体点，另有四个用于跟踪裁区的标量。"
    )
    config["runtime"] = dict(
        package="@litertjs/core", version="2.6.0", wasmDir="/models/litert/"
    )
    OUT.mkdir(parents=True, exist_ok=True)
    for key, value in config["tiers"].items():
        src = SOURCE / Path(value["path"]).name
        if not src.exists():
            continue
        assert hashlib.sha256(src.read_bytes()).hexdigest() == value["sha256"]
        with zipfile.ZipFile(src) as z:
            if key == "lite" or not (OUT / "detector.tflite").exists():
                det = z.read("pose_detector.tflite")
                (OUT / "detector.tflite").write_bytes(det)
            original = z.read("pose_landmarks_detector.tflite")
        modified = compact(original, heat="wrists" if key == "lite" else True)
        path = f"body16_{key}.tflite"
        (OUT / path).write_bytes(modified)
        value.update(
            path="/models/pose/" + path,
            bytes=len(modified),
            sha256=hashlib.sha256(modified).hexdigest(),
            detail=value["detail"] + " · VANGLE 16",
        )
        print(
            key,
            len(original),
            len(modified),
            macs(original),
            macs(modified),
            [
                list(decode(modified).subgraphs[0].tensors[i].shape)
                for i in decode(modified).subgraphs[0].outputs
            ],
        )
    if all("body16_" in v["path"] for v in config["tiers"].values()):
        (ROOT / "config/models.json").write_text(
            json.dumps(config, ensure_ascii=False, indent=2) + "\n"
        )


if __name__ == "__main__":
    main()
