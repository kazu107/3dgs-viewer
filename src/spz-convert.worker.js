// PLY → SPZ 変換ワーカー(アップロードスタジオ用)。
// 変換は Spark の WASM で同期的に走るため、画面を止めないようワーカーで実行し、
// 終わったらワーカーごと破棄して WASM のメモリも解放する。
import { transcodeSpz } from "@sparkjsdev/spark";
import {
  classifyPly,
  isSplatPly,
  maxAbsCoordinate,
  parsePlyHeader,
  spzFractionalBits,
} from "./ply-header.js";

self.onmessage = async (event) => {
  const { file, maxSh, opacityThreshold } = event.data;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const header = parsePlyHeader(bytes);
    const kind = classifyPly(header);
    if (!isSplatPly(kind)) {
      throw new Error("3DGS の PLY ではないため変換できません(点群はそのままアップロードします)");
    }
    const maxAbs = maxAbsCoordinate(bytes, header);
    if (maxAbs == null) throw new Error("この PLY の形式(ASCII 等)は変換に対応していません");
    const fractionalBits = spzFractionalBits(maxAbs);
    if (fractionalBits == null) {
      throw new Error(`座標が広すぎて SPZ では精度が足りません(最大 ${Math.round(maxAbs)})`);
    }

    const { fileBytes } = await transcodeSpz({
      inputs: [{ fileBytes: bytes, pathOrUrl: file.name }],
      maxSh,
      fractionalBits,
      opacityThreshold,
    });
    // WASM のメモリを指すビューだった場合に備えて、独立したバッファにしてから渡す
    let out = fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes);
    if (out.byteOffset !== 0 || out.byteLength !== out.buffer.byteLength) out = out.slice();
    const splats = header.elements.find((e) => e.name === "vertex")?.count ?? 0;
    self.postMessage({ ok: true, bytes: out, fractionalBits, maxAbs, splats }, [out.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, error: err?.message || String(err) });
  }
};
