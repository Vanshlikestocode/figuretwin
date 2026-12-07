// Generated H&E tissue. Nothing here is a real specimen. Colour follows Beer-Lambert absorption with the standard
// haematoxylin and eosin vectors (Ruifrok & Johnston 2001), so changing a tile's stain is physically what re-staining does.
export const TISSUE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uAt;      // where on the slide
uniform float uRot, uFlip, uZoom, uH, uE, uSeed;
float h1(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
vec2 h2(vec2 p){ float n = h1(p); return vec2(n, h1(p+n+17.1)); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x), mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }
// one layer of nuclei: returns (nucleus mask, rim, texture)
vec3 nuclei(vec2 p, float density, vec2 dir, float stretch, float size){
  vec2 ip=floor(p), fp=fract(p); vec3 best=vec3(0.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(x,y), id=ip+g, r=h2(id+uSeed);
    if(h1(id*1.7+9.2) > density) continue;
    vec2 d=g+.18+.64*r-fp;
    float a=(h1(id+4.4)-.5)*mix(6.28,.9,step(1.2,stretch)); mat2 m=mat2(cos(a),-sin(a),sin(a),cos(a));
    vec2 u=normalize(dir), q=m*vec2(dot(d,u), dot(d,vec2(-u.y,u.x)));
    float s=1.15+.5*h1(id+2.); q=vec2(q.x/(stretch*s), q.y*s);
    q+= .05*(vec2(vn(p*5.+id),vn(p*5.-id))-.5);
    float R=size*(.75+.5*h1(id+8.8)), L=length(q);
    float m0=smoothstep(R, R-.07, L); if(m0<=best.x) continue;
    float chrom=.55+.75*vn(p*13.+id*3.)-.3*vn(p*27.);
    float spot=smoothstep(.09,.03,length(q-R*.35*(h2(id+3.)-.5)*2.));
    best=vec3(m0, smoothstep(R-.14,R-.03,L)*m0, (chrom+spot*.9)*(.65+.7*h1(id+6.6)));
  }
  return best;
}
void main(){
  vec2 c=vUv-.5; if(uFlip>.5) c.x=-c.x;
  c=mat2(cos(uRot),-sin(uRot),sin(uRot),cos(uRot))*c/uZoom;
  vec2 p=uAt+c*8.5;
  vec2 w=p+1.1*(vec2(fbm(p*.45+uSeed),fbm(p*.45+31.+uSeed))-.5);
  // glands: big warped cells with a pale lumen and a ring of crowded nuclei
  vec2 gp=w*.2, gi=floor(gp), gf=fract(gp); float g1=9., g2=9.; vec2 gc=vec2(0.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y), o=g+.15+.7*h2(gi+g+uSeed*.3)-gf; float d=length(o); if(d<g1){ g2=g1; g1=d; gc=o; } else g2=min(g2,d); }
  float ragged=.05*(fbm(w*1.7)-.5);
  float lumen=smoothstep(.2,.17,g1+ragged*1.6)*step(.25,h1(floor(gp+gc)+2.2));
  float epi=smoothstep(.47,.43,g1+ragged)*(1.-lumen);
  float stroma=(1.-epi)*(1.-lumen);
  // fibres run around the glands
  vec2 dir=vec2(-gc.y,gc.x)+.35*(vec2(vn(w*.6),vn(w*.6+7.))-.5); dir/=max(length(dir),.001);
  vec2 fc=vec2(dot(w,dir)*.55, dot(w,vec2(-dir.y,dir.x))*3.2);
  float fib=fbm(fc+fbm(w)*1.6); fib=1.-abs(2.*fib-1.);
  float gap=smoothstep(.60,.72,fbm(w*.8+12.))*stroma;
  vec3 nE=nuclei(w*1.75, .93, gc+.001, 1.0, .33);
  vec3 nS=nuclei(w*1.5+40., .42, dir, 2.1, .26);
  vec3 nL=nuclei(w*2.6+80., .95*smoothstep(.56,.66,fbm(w*.35+5.)), vec2(1.,0.), 1., .34); // lymphocytes in clumps
  float E=0., H=0.;
  float grain=fbm(p*6.);
  E+=epi*(.42+.3*grain)+stroma*(.28+.75*fib*fib)*(1.-.85*gap);
  H+=epi*.13+stroma*.03;
  H+=epi*nE.x*(.75+.75*nE.z+.35*nE.y); E-=epi*nE.x*.12;
  H+=stroma*(1.-gap)*(nS.x*(.8+.6*nS.z)); H+=stroma*nL.x*(1.1+.6*nL.z);
  // brush border along the lumen, and a few red cells
  E+=smoothstep(.03,.0,abs(g1+ragged*1.6-.205))*.5*step(.001,lumen+epi);
  vec2 ri=floor(w*3.1), rf=fract(w*3.1)-.2-.6*h2(ri+3.); float rbc=smoothstep(.27,.2,length(rf))*step(.86,h1(ri+1.7))*step(.52,fbm(w*.5+60.))*stroma;
  E+=rbc*1.15; E*=uE; H*=uH;
  vec3 od=H*vec3(1.25,1.36,.56)+E*vec3(.08,.98,.30);
  vec3 col=vec3(1.0,.985,.995)*exp(-od);
  col+=(h1(p*91.)-.5)*.018;
  gl_FragColor=vec4(col,1.);
}`;
export const PASS = /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
