// PLY ヘッダの解析と、PLY → SPZ 変換の可否・座標精度の判定。
// メインスレッド(ファイル一覧の表示)と変換ワーカーの両方から使う。

const TYPE_SIZES = {
  char: 1, int8: 1, uchar: 1, uint8: 1,
  short: 2, int16: 2, ushort: 2, uint16: 2,
  int: 4, int32: 4, uint: 4, uint32: 4,
  float: 4, float32: 4, double: 8, float64: 8,
};

/**
 * PLY のヘッダを読む。bytes は先頭部分だけでもよい。
 * @returns {{format: string, elements: {name, count, properties}[], dataOffset: number} | null}
 */
export function parsePlyHeader(bytes) {
  const head = bytes.subarray(0, Math.min(bytes.length, 1 << 20));
  // latin1 は1バイト=1文字なので、文字位置がそのままバイト位置になる
  const text = new TextDecoder("latin1").decode(head);
  if (!text.startsWith("ply")) return null;
  const end = text.indexOf("end_header");
  if (end < 0) return null;
  let dataOffset = end + "end_header".length;
  if (text[dataOffset] === "\r") dataOffset += 1;
  if (text[dataOffset] === "\n") dataOffset += 1;

  let format = null;
  const elements = [];
  for (const line of text.slice(0, end).split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === "format") {
      format = parts[1];
    } else if (parts[0] === "element") {
      elements.push({ name: parts[1], count: Number(parts[2]), properties: [] });
    } else if (parts[0] === "property" && elements.length > 0) {
      const props = elements[elements.length - 1].properties;
      if (parts[1] === "list") props.push({ name: parts[4], type: parts[3], list: true });
      else props.push({ name: parts[2], type: parts[1] });
    }
  }
  return { format, elements, dataOffset };
}

/**
 * PLY の中身の種類。
 * - "gaussian":   通常の 3DGS(学習結果)の PLY
 * - "compressed": SuperSplat 等の圧縮 PLY(これも 3DGS)
 * - "pointcloud": 色付き点群など(ガウシアンの属性を持たない)
 * - "unknown":    ヘッダが読めない
 */
export function classifyPly(header) {
  const vertex = header?.elements.find((e) => e.name === "vertex");
  if (!vertex) return "unknown";
  const names = new Set(vertex.properties.map((p) => p.name));
  if (names.has("packed_position") && header.elements.some((e) => e.name === "chunk")) {
    return "compressed";
  }
  if (names.has("scale_0") && names.has("rot_0") && names.has("opacity")) return "gaussian";
  return "pointcloud";
}

export const isSplatPly = (kind) => kind === "gaussian" || kind === "compressed";

/**
 * 全スプラット座標の絶対値の最大(広域シーンの SPZ 精度決定用)。
 * 通常 PLY は全頂点の x/y/z、圧縮 PLY はチャンクの min/max を走査する。
 * 対応していない形式(ASCII・ビッグエンディアン・可変長リスト)は null。
 */
export function maxAbsCoordinate(bytes, header) {
  if (header.format !== "binary_little_endian") return null;
  const kind = classifyPly(header);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = header.dataOffset;
  let maxAbs = 0;
  let found = false;

  for (const el of header.elements) {
    if (el.properties.some((p) => p.list)) return null;
    let stride = 0;
    const fieldOffsets = {};
    for (const p of el.properties) {
      const size = TYPE_SIZES[p.type];
      if (!size) return null;
      fieldOffsets[p.name] = { at: stride, type: p.type };
      stride += size;
    }

    const wanted =
      kind === "compressed"
        ? el.name === "chunk" ? ["min_x", "min_y", "min_z", "max_x", "max_y", "max_z"] : []
        : el.name === "vertex" ? ["x", "y", "z"] : [];
    const fields = wanted.map((n) => fieldOffsets[n]).filter(Boolean);
    if (wanted.length > 0 && fields.length !== wanted.length) return null;

    if (fields.length > 0) {
      if (offset + stride * el.count > bytes.byteLength) return null;
      for (let i = 0; i < el.count; i++) {
        const base = offset + i * stride;
        for (const f of fields) {
          const v =
            f.type === "double" || f.type === "float64"
              ? dv.getFloat64(base + f.at, true)
              : dv.getFloat32(base + f.at, true);
          const a = Math.abs(v);
          if (a > maxAbs && Number.isFinite(a)) maxAbs = a;
        }
      }
      found = true;
    }
    offset += stride * el.count;
  }
  return found ? maxAbs : null;
}

/**
 * SPZ は位置を 24bit 符号付き固定小数点(|x| × 2^bits < 2^23)で保存する。
 * 既定の 12bit だと ±2048 を超える座標が溢れて壊れるため、
 * 座標の広さに合わせて小数部のビット数を下げる(精度 = 1/2^bits)。
 * 精度が 1/64 (約1.6cm) より粗くなるほど広い場合は null(変換しない)。
 */
export function spzFractionalBits(maxAbs) {
  if (!(maxAbs > 0)) return 12;
  const bits = Math.min(12, Math.floor(23 - Math.log2(maxAbs * 1.01)));
  return bits >= 6 ? bits : null;
}
