import * as THREE from "three";
import { PASS, TISSUE } from "./tissue";

// The hero: a wall of glass tiles, two of which are secretly the same picture. Colours come in from CSS tokens.
export interface Twin { a: number; b: number; rot: number; flip: boolean; zoom: number }
export interface TileImage { w: number; h: number; d: Uint8Array }
export interface Found { rotation: number; mirror: boolean; zoom: number; cx: number; cy: number } // B in A's frame, centre in A widths
export interface Hooks { pair: (a: number, b: number) => void; hover: (i: number | null) => void; held: (i: number | null) => void }

const RES = 512;
const TILE_V = /* glsl */ `varying vec2 vUv; varying vec3 vN, vP; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vP=mv.xyz; vN=normalMatrix*normal; gl_Position=projectionMatrix*mv; }`;
const TILE_F = /* glsl */ `
precision highp float;
varying vec2 vUv; varying vec3 vN, vP;
uniform sampler2D uTex; uniform vec2 uLens; uniform float uLensR, uLensOn, uPick, uFade, uFocus, uGrid, uGlow, uTime; uniform vec3 uMark; uniform float uBlocks; uniform sampler2D uCells;
float box(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
void main(){
  float d=box(vUv-.5, vec2(.5), .045), aa=fwidth(d);
  float alpha=1.-smoothstep(-aa,aa*.2,d); if(alpha<.01) discard;
  vec2 uv=vUv, fr=gl_FragCoord.xy-uLens; float L=length(fr)/uLensR;
  float in_=(1.-smoothstep(.97,1.,L))*uLensOn;
  float mag=mix(1., mix(.46,.62,smoothstep(.55,1.,L)), in_);
  // magnify about the lens centre: step back along the screen derivatives of uv
  vec2 ux=dFdx(vUv), uy=dFdy(vUv); vec2 off=(ux*fr.x+uy*fr.y)*(mag-1.); uv+=off;
  float off_=in_*step(0.001, max(max(-uv.x,uv.x-1.),max(-uv.y,uv.y-1.))); // under the lens, past this slide's edge: bare glass
  uv=clamp(uv,.004,.996);
  float lod=uFocus*(1.-in_);
  vec2 ca=normalize(fr+.001)*(ux*1.+uy*1.)*smoothstep(.7,1.,L)*in_*1.6;
  vec3 col=vec3(textureLod(uTex,uv+ca,lod+log2(max(1.,length(ux)*${RES}.*mag))).r, 0., 0.);
  float l2=lod+log2(max(1.,length(ux)*${RES}.*mag));
  col.g=textureLod(uTex,uv,l2).g; col.b=textureLod(uTex,uv-ca,l2).b;
  col=mix(col, vec3(.97,.86,.92), off_);
  // pixel dive
  if(uGrid>0.){
    vec2 n=vec2(16.), id=floor(uv*n), f=fract(uv*n);
    float ok=texture2D(uCells,(id+.5)/16.).r, order=fract(sin(dot(id,vec2(12.9,78.2)))*437.5);
    float on=smoothstep(order*.8,order*.8+.2,uGrid);
    float line=min(min(f.x,1.-f.x),min(f.y,1.-f.y)); float fw=fwidth(uv.x)*16.;
    float edge=1.-smoothstep(fw*.8,fw*1.8,line-.035);
    col=mix(col, mix(col*.45, col*1.04, step(.5,ok)), on*.85);
    col=mix(col, uMark, on*edge*step(.5,ok)*.95);
  }
  // glass: a bevel catching light from the top left, and a rim where the lens meets it
  vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N;
  float bev=smoothstep(-.035,0.,d), lit=dot(normalize(vUv-.5), vec2(-.7,.7));
  col+=bev*lit*.28; col=mix(col, vec3(1.), bev*.22);
  float spec=pow(max(0.,dot(reflect(normalize(vP),N), normalize(vec3(-.35,.5,.8)))), 34.); col+=spec*.22;
  float rim=smoothstep(.9,.985,L)*(1.-smoothstep(.985,1.0,L))*uLensOn; col=mix(col, vec3(1.), rim*.85);
  float shade=smoothstep(1.0,1.12,L); col*=mix(1., .9+.1*shade, uLensOn*step(1.,L));
  float ring=1.-smoothstep(aa,aa*2.2,abs(d+.018)-.011); col=mix(col,uMark,ring*max(uPick,uGlow));
  gl_FragColor=vec4(col, alpha*uFade);
  #include <colorspace_fragment>
}`;
const SHADOW_F = /* glsl */ `varying vec2 vUv; uniform float uFade; uniform vec3 uInk; void main(){ vec2 q=abs(vUv-.5)-.33; float d=length(max(q,0.))+min(max(q.x,q.y),0.); float a=smoothstep(.17,-.06,d); gl_FragColor=vec4(uInk, a*a*.2*uFade); }`;

interface Tile { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; rt: THREE.WebGLRenderTarget; home: THREE.Vector3; lift: number; seed: number; shake: number; pos: THREE.Vector3; warm: number }
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); }, mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class Slide {
  tiles: Tile[] = []; twin!: Twin;
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  private ray = new THREE.Raycaster(); private mouse = new THREE.Vector2(9, 9); private px = new THREE.Vector2(-999, -999); private lens = new THREE.Vector2(-999, -999); private lensOn = 0;
  private raf = 0; private t0 = 0; private last = 0; private fit = 10; private cols = 7; private rows = 4;
  private hot: number | null = null; private sel: number | null = null; private drag: number | null = null; private downAt = { x: 0, y: 0, t: 0 }; private moved = false;
  private solveT = 0; private solving = false; private frozen = false; private tilt = new THREE.Vector2(); private visible = true;
  private found: Found = { rotation: 0, mirror: false, zoom: 1, cx: 0, cy: 0 };
  private seen = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.wake(); });
  scroll = 0; // 0 play, 1 aligned, 2 pixels, 3 gone
  private cells = new THREE.DataTexture(new Uint8Array(256).fill(255), 16, 16, THREE.RedFormat);

  constructor(private canvas: HTMLCanvasElement, private hooks: Hooks, private opt: { reduced: boolean; mark: string; ink: string }) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.r.setPixelRatio(Math.min(2, devicePixelRatio));
    this.cells.needsUpdate = true; this.resize(); this.deal();
    canvas.addEventListener("pointermove", this.move); canvas.addEventListener("pointerdown", this.down); addEventListener("pointerup", this.up); addEventListener("pointercancel", this.cancel);
    canvas.addEventListener("pointerleave", this.leave); addEventListener("resize", this.resize); document.addEventListener("visibilitychange", this.wake);
    this.seen.observe(canvas);
    this.t0 = performance.now(); this.wake();
  }
  get count() { return this.tiles.length; }

  /** Fresh tissue, with a new hidden twin. */
  deal() {
    for (const t of this.tiles) { this.scene.remove(t.mesh, t.shadow); t.rt.dispose(); t.mesh.material.dispose(); t.mesh.geometry.dispose(); t.shadow.material.dispose(); t.shadow.geometry.dispose(); }
    this.tiles = []; this.solveT = 0; this.solving = false; this.sel = this.drag = this.hot = null;
    const narrow = this.canvas.clientWidth < 720; this.cols = narrow ? 3 : 7; this.rows = narrow ? 6 : 4;
    const spots: [number, number][] = [];
    for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) if (narrow ? y >= 2 : !(x < 3 && (y === 1 || y === 2))) spots.push([x, y]); // the gap is where the headline sits
    const n = spots.length, seed = Math.random() * 50, a = Math.floor(Math.random() * n);
    let b = a; while (b === a || Math.hypot(spots[a][0] - spots[b][0], spots[a][1] - spots[b][1]) < 1.6) b = Math.floor(Math.random() * n);
    this.twin = { a, b, rot: (70 + Math.random() * 130) * (Math.PI / 180) * (Math.random() < 0.5 ? -1 : 1), flip: true, zoom: 1.08 + Math.random() * 0.12 };
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), one = new THREE.Scene(); one.add(quad); const dummy = new THREE.Camera();
    spots.forEach(([x, y], i) => {
      const src = i === b ? a : i, tw = i === b;
      const rt = new THREE.WebGLRenderTarget(RES, RES, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8 });
      quad.material = new THREE.ShaderMaterial({ vertexShader: PASS, fragmentShader: TISSUE, uniforms: {
        uAt: { value: new THREE.Vector2(13.7 * src + seed * 3, 9.1 * ((src * 7) % 11) + seed) }, uSeed: { value: Math.floor(seed) }, uRot: { value: tw ? this.twin.rot : 0 }, uFlip: { value: tw && this.twin.flip ? 1 : 0 }, uZoom: { value: tw ? this.twin.zoom : 1 },
        uH: { value: 0.72 + 0.6 * Math.abs(Math.sin(i * 12.9 + seed)) }, uE: { value: 0.55 + 0.85 * Math.abs(Math.sin(i * 7.3 + seed)) } } });
      this.r.setRenderTarget(rt); this.r.render(one, dummy); (quad.material as THREE.ShaderMaterial).dispose();
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: TILE_V, fragmentShader: TILE_F, transparent: true, side: THREE.DoubleSide, uniforms: {
        uTex: { value: rt.texture }, uLens: { value: new THREE.Vector2() }, uLensR: { value: 100 }, uLensOn: { value: 0 }, uPick: { value: 0 }, uGlow: { value: 0 }, uFade: { value: 1 }, uFocus: { value: 0 }, uGrid: { value: 0 }, uTime: { value: 0 }, uBlocks: { value: 16 }, uMark: { value: new THREE.Color(this.opt.mark) }, uCells: { value: this.cells } } }));
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.ShaderMaterial({ vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: SHADOW_F, transparent: true, depthWrite: false, uniforms: { uFade: { value: 1 }, uInk: { value: new THREE.Color(this.opt.ink) } } }));
      const home = new THREE.Vector3((x - (this.cols - 1) / 2) * 1.055, ((this.rows - 1) / 2 - y) * 1.055, 0);
      mesh.position.copy(home); shadow.renderOrder = -1; this.scene.add(shadow, mesh);
      this.tiles.push({ mesh, shadow, rt, home, lift: 0, seed: Math.abs(Math.sin(i * 91.7)) , shake: 0, pos: home.clone(), warm: 0 });
    });
    this.r.setRenderTarget(null); quad.geometry.dispose(); this.resize(); this.wake();
  }

  /** The exact pixels on screen, for the engine to read. */
  async pixels(i: number): Promise<TileImage> {
    const full = new Uint8Array(RES * RES * 4);
    await this.r.readRenderTargetPixelsAsync(this.tiles[i].rt, 0, 0, RES, RES, full);
    const h = RES / 2, d = new Uint8Array(h * h * 4); // half size, top row first
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let c = 0; c < 4; c++) { const p = ((RES - 1 - y * 2) * RES + x * 2) * 4 + c; d[(y * h + x) * 4 + c] = (full[p] + full[p + 4] + full[p - RES * 4] + full[p - RES * 4 + 4]) / 4; }
    return { w: h, h, d };
  }
  solve(found: Found, cells: number[], play = true) { this.found = found; cells.forEach((v, i) => { (this.cells.image.data as Uint8Array)[(15 - Math.floor(i / 16)) * 16 + (i % 16)] = v ? 255 : 0; }); this.cells.needsUpdate = true; this.sel = this.drag = null; if (play) this.solving = true; this.hooks.held(null); this.wake(); }
  get solved() { return this.solving || this.solveT > 0; }
  reject(a: number, b: number) { for (const i of [a, b]) this.tiles[i].shake = 1; this.sel = null; this.hooks.held(null); this.wake(); }
  /** Keyboard and buttons do what the pointer does. */
  pick(i: number) {
    if (this.solved) return;
    if (this.sel === null) { this.sel = i; this.hooks.held(i); } else if (this.sel === i) { this.sel = null; this.hooks.held(null); } else this.hooks.pair(this.sel, i);
    this.wake();
  }
  focus(i: number | null) { this.hot = i; this.wake(); }
  setScroll(s: number) { this.scroll = s; this.wake(); }
  freeze(v: boolean) { this.frozen = v; this.wake(); }

  private at(e: PointerEvent) { const b = this.canvas.getBoundingClientRect(); this.mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); const k = this.r.getPixelRatio(); this.px.set((e.clientX - b.left) * k, (b.height - e.clientY + b.top) * k); }
  private under(skip: number | null): number | null {
    this.ray.setFromCamera(this.mouse, this.cam);
    const hit = this.ray.intersectObjects(this.tiles.filter((_, i) => i !== skip).map((t) => t.mesh))[0];
    return hit ? this.tiles.findIndex((t) => t.mesh === hit.object) : null;
  }
  private move = (e: PointerEvent) => {
    this.at(e); this.lensOn = e.pointerType === "mouse" && !this.solved && this.scroll < 0.2 ? 1 : 0;
    if (this.drag !== null && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 8) this.moved = true;
    const h = this.solved ? null : this.under(this.drag); if (h !== this.hot) { this.hot = h; this.hooks.hover(h); }
    this.canvas.style.cursor = this.drag !== null && this.moved ? "grabbing" : h !== null ? "none" : "default"; this.wake();
  };
  private down = (e: PointerEvent) => {
    this.at(e); if (this.solved || this.scroll > 0.3) return; const i = this.under(null); if (i === null) return;
    this.drag = i; this.moved = false; this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
  };
  private up = (e: PointerEvent) => {
    if (this.drag === null) return; this.at(e); const d = this.drag; this.drag = null;
    if (!this.moved) this.pick(d); else { const o = this.under(d); if (o !== null) this.hooks.pair(d, o); else this.hooks.held(this.sel); }
    this.moved = false; this.wake();
  };
  private cancel = () => { this.drag = null; this.moved = false; };
  private leave = () => { this.lensOn = 0; this.hot = null; this.hooks.hover(null); };

  resize = () => {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.r.setSize(w, h, false); this.cam.aspect = w / h;
    const H = this.rows * 1.055, W = this.cols * 1.055, t = Math.tan((this.cam.fov * Math.PI) / 360);
    // cover the screen: edges bleed off a little (phones: fit the width)
    this.fit = w < 720 ? W / (2 * t * this.cam.aspect) * 1.02 : Math.min(H / (2 * t), W / (2 * t * this.cam.aspect)) * 0.99;
    this.cam.updateProjectionMatrix(); this.wake();
  };
  wake = () => { if (!this.raf && this.visible && !document.hidden) this.raf = requestAnimationFrame(this.frame); };

  private frame = (now: number) => {
    this.raf = 0; const dt = Math.min(0.1, (now - (this.last || now)) / 1000); this.last = now; const t = (now - this.t0) / 1000, calm = this.opt.reduced;
    if (this.solving && this.solveT < 1) this.solveT = calm ? 1 : Math.min(1, this.solveT + dt / 3.2);
    const solve = Math.max(this.solveT, clamp(this.scroll)), scatter = ease(solve / 0.5), align = ease((solve - 0.5) / 0.5), dive = ease(this.scroll - 1), grid = clamp((this.scroll - 1.35) / 0.55), gone = ease((this.scroll - 2.1) / 0.6);
    const k = 1 - Math.exp(-dt * 9), { a, b } = this.twin, f = this.found, narrow = this.cols < 5;
    this.tilt.lerp(calm ? new THREE.Vector2() : new THREE.Vector2(clamp(this.mouse.x, -1, 1), clamp(this.mouse.y, -1, 1)).multiplyScalar(this.mouse.x > 2 ? 0 : 1), k * 0.5);
    this.lens.lerp(this.px, Math.min(1, k * 2.2));
    const wob = calm ? 0 : 1, pr = this.r.getPixelRatio();
    // a point under the pointer, for the tile in hand
    this.ray.setFromCamera(this.mouse, this.cam); const hand = new THREE.Vector3(); this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.7), hand);
    // stage centre: beside the text on a desktop, under it on a phone
    const big = narrow ? 1.75 : 2.3, stageX = narrow ? 0 : 1.55, stageY = narrow ? -0.75 : 0;
    this.tiles.forEach((q, i) => {
      const intro = calm ? 1 : ease((t - 0.1 - q.seed * 0.7) / 0.8), m = q.mesh, u = m.material.uniforms, isTwin = i === a || i === b, inHand = this.drag === i && this.moved;
      const target = q.home.clone(); let z = 0;
      if (inHand) { target.set(hand.x, hand.y, 0.7); z = 0.7; }
      else if (this.hot === i || this.sel === i) z = 0.22;
      q.lift = mix(q.lift, z, k); q.pos.lerp(target, inHand ? Math.min(1, k * 2.4) : k); q.warm = mix(q.warm, this.sel === i || (this.drag !== null && this.moved && this.hot === i) ? 1 : 0, k);
      q.shake = Math.max(0, q.shake - dt * 1.6);
      let x = q.pos.x + Math.sin(q.shake * 26) * q.shake * 0.07, y = q.pos.y + wob * Math.sin(t * 0.8 + i * 1.7) * 0.008, zz = q.lift + wob * Math.sin(t * 0.6 + i * 2.3) * 0.03, s = 1, rx = 0, ry = 0, rz = 0, fade = intro;
      zz += (1 - intro) * 2.4; rx += (1 - intro) * 0.9;
      if (!isTwin) { // the rest of the slide falls away
        const g = scatter * (1.1 + q.seed * 0.9); y -= g * g * 4.2; x += g * (q.seed - 0.5) * 2.5; zz -= g * 1.5; rx += g * (1.6 * q.seed + 0.5); rz += g * (q.seed - 0.5) * 3; fade *= 1 - ease((scatter - 0.35) / 0.6);
      } else {
        const isA = i === a, side = isA ? -1 : 1;
        const sx = narrow ? stageX + side * 0.62 : stageX + side * 0.8, sy = narrow ? stageY : stageY + side * 0.1, ss = narrow ? 1.15 : 1.42;
        x = mix(x, sx, scatter); y = mix(y, sy, scatter); s = mix(1, ss, scatter); zz = mix(zz, 0.4, scatter) + Math.sin(scatter * Math.PI) * 0.8;
        if (isA) { x = mix(x, stageX, align); y = mix(y, stageY, align); s = mix(s, big, align); }
        else {
          // B travels to A and takes the turn, flip and size the engine measured
          const S = big / f.zoom, rot = (f.rotation * Math.PI) / 180;
          x = mix(x, stageX + f.cx * big, align); y = mix(y, stageY + f.cy * big, align); s = mix(s, S, align); zz += Math.sin(align * Math.PI) * 1.1 + 0.03 * align;
          rz += rot * align; ry += f.mirror ? Math.PI * align : 0; fade *= 1 - 0.5 * ease((align - 0.75) / 0.2) * (1 - ease((solve - 0.97) / 0.03)) - ease((this.scroll - 1.02) / 0.1);
        }
        u.uGlow.value = Math.max(0, Math.sin(clamp((align - 0.9) / 0.1) * Math.PI)) + (scatter > 0.2 ? 0.9 * (1 - dive) : 0);
        if (isA) { u.uGrid.value = grid; s *= 1 + dive * (narrow ? 0.35 : 0.5); }
        zz += dive * 1.2; rz += isA ? dive * 0.09 : 0;
        fade *= 1 - gone; y += gone * 1.5;
      }
      m.position.set(x, y, zz); m.rotation.set(rx, ry, rz); m.scale.setScalar(s); m.renderOrder = inHand ? 50 : Math.round(zz * 10) + (isTwin ? 20 : 0) + (i === b ? 1 : 0);
      m.visible = fade > 0.01; q.shadow.visible = m.visible && scatter < 0.98 || (isTwin && m.visible); q.shadow.position.set(x + 0.04 + zz * 0.08, y - 0.06 - zz * 0.14, zz - 0.25 - q.lift); q.shadow.scale.setScalar(s * (1 + q.lift * 0.3)); q.shadow.rotation.z = rz; q.shadow.material.uniforms.uFade.value = fade * clamp(0.75 + q.lift); q.shadow.renderOrder = m.renderOrder - 1;
      u.uFade.value = fade; u.uPick.value = q.warm;
      // someone is gently turning the focus knob
      const wave = Math.max(0, Math.sin(q.home.x * 0.55 - q.home.y * 0.3 - t * 0.55)); u.uFocus.value = calm || solve > 0.1 ? 0 : 2.6 * Math.pow(wave, 8) * (this.hot === i || inHand ? 0 : 1);
      u.uLens.value.copy(this.lens); u.uLensR.value = Math.min(120, this.canvas.clientWidth * 0.13) * pr; u.uLensOn.value = mix(u.uLensOn.value, this.lensOn * (this.hot !== null && !inHand && this.scroll < 0.2 && !this.solved ? 1 : 0), k);
    });
    this.cam.position.set(this.tilt.x * 0.5, this.tilt.y * 0.32, this.fit); this.cam.lookAt(0, 0, 0);
    this.r.render(this.scene, this.cam);
    if (!this.frozen && !(calm && t > 2 && !this.solving)) this.wake();
  };
  dispose() {
    cancelAnimationFrame(this.raf); this.visible = false; removeEventListener("pointerup", this.up); removeEventListener("pointercancel", this.cancel); removeEventListener("resize", this.resize); document.removeEventListener("visibilitychange", this.wake);
    this.seen.disconnect(); for (const t of this.tiles) { t.rt.dispose(); t.mesh.material.dispose(); t.mesh.geometry.dispose(); t.shadow.material.dispose(); t.shadow.geometry.dispose(); } this.r.dispose();
  }
}
