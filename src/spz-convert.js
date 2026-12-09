// アップロードスタジオの PLY → SPZ 変換(呼び出し側)。
import { classifyPly, parsePlyHeader } from "./ply-header.js";

// これ未満の不透明度のスプラットは見えないので変換時に捨てる
// (SPZ は不透明度を 8bit で保存するため、1/255 未満はどのみち 0 になる)
const OPACITY_THRESHOLD = 1 / 255;

/** ファイル先頭のヘッダだけ読んで PLY の種類を判定する(classifyPly の戻り値) */
export async function inspectPlyFile(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 1 << 18).arrayBuffer());
    return classifyPly(parsePlyHeader(head));
  } catch {
    return "unknown";
  }
}

/**
 * 3DGS の PLY を SPZ に変換する(ワーカーで実行)。
 * @param {File} file
 * @param {{maxSh?: number}} options maxSh: 残す球面調和の次数 0〜3
 * @returns {Promise<{file: File, fractionalBits: number, maxAbs: number, splats: number}>}
 */
export function convertPlyToSpz(file, { maxSh = 3 } = {}) {
  const worker = new Worker(new URL("./spz-convert.worker.js", import.meta.url), {
    type: "module",
    name: "ply-to-spz",
  });
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (!data.ok) return reject(new Error(data.error));
      const name = `${file.name.replace(/\.[^.]+$/, "")}.spz`;
      resolve({
        file: new File([data.bytes], name, { type: "application/octet-stream" }),
        fractionalBits: data.fractionalBits,
        maxAbs: data.maxAbs,
        splats: data.splats,
      });
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      reject(new Error(e.message || "変換中にエラーが発生しました(メモリ不足の可能性があります)"));
    };
    worker.postMessage({ file, maxSh, opacityThreshold: OPACITY_THRESHOLD });
  }).finally(() => worker.terminate());
}
