// Fitted by bench/fit.mjs on the training papers only. Features: see bestAlignment() in match.ts.
export interface Logit { w: number[]; b: number; cut: number }
export const MODEL: Record<"photo" | "gray" | "plot", Logit> = {
  photo: { w: [0.486, 0.154, 4.111, 0.515, 0.791, -2.188, 0.958, -0.34, 1.461], b: -10.23, cut: 0.71160 },
  gray: { w: [1.784, 0, 0, 1.255, 0.112, 0.261, 0, -0.987, 2.546], b: -10.906, cut: 0.61981 },
  plot: { w: [0, 0.404, 11.753, 0.404, 0, -3.256, 0.03, 6.126, 5.376], b: -20.421, cut: 0.80945 },
};
