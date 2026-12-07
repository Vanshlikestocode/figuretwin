declare module "utif2" {
  interface Ifd { width: number; height: number; [k: string]: unknown }
  const U: { decode(b: ArrayBuffer): Ifd[]; decodeImage(b: ArrayBuffer, i: Ifd): void; toRGBA8(i: Ifd): Uint8Array; default?: never };
  export default U;
}
