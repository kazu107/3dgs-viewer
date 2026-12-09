// 軽量モード(スマホ向け)。通常ビューアと AR ページで共有する。
// - フォービエーション: 視線の中心は細かいまま、画面の端・背後の LoD 詳細を下げる
// - LoD の描画スプラット数の予算を減らす(中心の画質はフォービエーションで保つ)
// - 1.5px 未満の極小スプラットを LoD で選ばない
// - 描画解像度(devicePixelRatio)の上限を下げる
// LoD のないシーンでは、効くのは解像度の上限だけ。
import { isMobile } from "@sparkjsdev/spark";

/**
 * スマホ・タブレットでは既定でオン。
 * Spark の isMobile() はタッチ対応か(Windows は除外)で判定するので、
 * UA が Android / iOS のものも含める(iPadOS のデスクトップ表示は isMobile 側で拾える)。
 */
export const LITE_DEFAULT =
  isMobile() || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// 中心50°は全詳細、100°の位置で0.5倍、真後ろで0.1倍まで下げる
const LITE_SPARK = {
  coneFov0: 50,
  coneFov: 100,
  coneFoveate: 0.5,
  behindFoveate: 0.1,
  lodRenderScale: 1.5,
};

/** 軽量モード時に LoD のスプラット数予算へ掛ける係数 */
export const LITE_LOD_BUDGET = 0.7;

/** 描画解像度(pixel ratio)の上限 */
export const maxPixelRatio = (lite) => (lite ? 1.5 : 2);

const sparkDefaults = new WeakMap();

/** SparkRenderer のフォービエーション関連を軽量モード用/既定値に切り替える */
export function applyLiteFoveation(spark, lite) {
  if (!sparkDefaults.has(spark)) {
    const defaults = {};
    for (const key of Object.keys(LITE_SPARK)) defaults[key] = spark[key];
    sparkDefaults.set(spark, defaults);
  }
  Object.assign(spark, lite ? LITE_SPARK : sparkDefaults.get(spark));
}
