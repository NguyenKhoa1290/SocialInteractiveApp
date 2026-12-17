// Float32 WebGL2 port of AMD FSR 1 (EASU + RCAS).
// Reference: GPUOpen-Effects/FidelityFX-FSR, ffx-fsr/ffx_fsr1.h (2021).
// See /fsr-LICENSE.txt. texelFetch replaces textureGather for WebGL2;
// exact reciprocals and epsilon guards replace native GPU approximations.
export const vertexShader = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const header = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D image;
uniform vec2 inputSize;
uniform vec2 outputSize;
out vec4 color;
vec3 loadPixel(ivec2 p) {
  return texelFetch(image, clamp(p, ivec2(0), ivec2(inputSize)-1), 0).rgb;
}
float luma(vec3 c) { return c.g + 0.5 * (c.r + c.b); }
`;

export const easuShader = header + `
void direction(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e) {
  float dx = d-b;
  float dy = e-a;
  dir += vec2(dx,dy)*w;
  vec2 lengths = clamp(abs(vec2(dx,dy)) / max(vec2(max(abs(d-c),abs(c-b)),max(abs(e-c),abs(c-a))),vec2(1e-6)),0.0,1.0);
  len += dot(lengths,lengths)*w;
}
void tap(inout vec3 accum, inout float weight, vec2 offset, vec2 dir, vec2 len, float lob, float clipDistance, vec3 c) {
  vec2 v = vec2(dot(offset,dir),dot(offset,vec2(-dir.y,dir.x))) * len;
  float d2 = min(dot(v,v),clipDistance);
  float base = 0.4*d2-1.0;
  float window = lob*d2-1.0;
  base = 1.5625*base*base-0.5625;
  float w = base*window*window;
  accum += c*w; weight += w;
}
void main() {
  vec2 pp = gl_FragCoord.xy*inputSize/outputSize-0.5;
  ivec2 fp = ivec2(floor(pp)); pp = fract(pp);
  vec3 b=loadPixel(fp+ivec2(0,-1)), c=loadPixel(fp+ivec2(1,-1));
  vec3 e=loadPixel(fp+ivec2(-1,0)), f=loadPixel(fp), g=loadPixel(fp+ivec2(1,0)), h=loadPixel(fp+ivec2(2,0));
  vec3 i=loadPixel(fp+ivec2(-1,1)), j=loadPixel(fp+ivec2(0,1)), k=loadPixel(fp+ivec2(1,1)), l=loadPixel(fp+ivec2(2,1));
  vec3 n=loadPixel(fp+ivec2(0,2)), o=loadPixel(fp+ivec2(1,2));
  vec2 dir=vec2(0.0); float len=0.0;
  direction(dir,len,(1.0-pp.x)*(1.0-pp.y),luma(b),luma(e),luma(f),luma(g),luma(j));
  direction(dir,len,pp.x*(1.0-pp.y),luma(c),luma(f),luma(g),luma(h),luma(k));
  direction(dir,len,(1.0-pp.x)*pp.y,luma(f),luma(i),luma(j),luma(k),luma(n));
  direction(dir,len,pp.x*pp.y,luma(g),luma(j),luma(k),luma(l),luma(o));
  float norm=dot(dir,dir);
  dir = norm<1.0/32768.0 ? vec2(1.0,0.0) : dir*inversesqrt(norm);
  len = len*0.5; len *= len;
  float stretch=dot(dir,dir)/max(max(abs(dir.x),abs(dir.y)),1e-6);
  vec2 length2=vec2(1.0+(stretch-1.0)*len,1.0-0.5*len);
  float lob=0.5+((0.25-0.04)-0.5)*len;
  float clipDistance=1.0/lob;
  vec3 accum=vec3(0.0); float weight=0.0;
  tap(accum,weight,vec2(0,-1)-pp,dir,length2,lob,clipDistance,b);
  tap(accum,weight,vec2(1,-1)-pp,dir,length2,lob,clipDistance,c);
  tap(accum,weight,vec2(-1,1)-pp,dir,length2,lob,clipDistance,i);
  tap(accum,weight,vec2(0,1)-pp,dir,length2,lob,clipDistance,j);
  tap(accum,weight,vec2(0,0)-pp,dir,length2,lob,clipDistance,f);
  tap(accum,weight,vec2(-1,0)-pp,dir,length2,lob,clipDistance,e);
  tap(accum,weight,vec2(1,1)-pp,dir,length2,lob,clipDistance,k);
  tap(accum,weight,vec2(2,1)-pp,dir,length2,lob,clipDistance,l);
  tap(accum,weight,vec2(2,0)-pp,dir,length2,lob,clipDistance,h);
  tap(accum,weight,vec2(1,0)-pp,dir,length2,lob,clipDistance,g);
  tap(accum,weight,vec2(1,2)-pp,dir,length2,lob,clipDistance,o);
  tap(accum,weight,vec2(0,2)-pp,dir,length2,lob,clipDistance,n);
  vec3 lo=min(min(f,g),min(j,k)), hi=max(max(f,g),max(j,k));
  color=vec4(clamp(accum/max(weight,1e-6),lo,hi),1.0);
}`;

export const rcasShader = header + `
void main() {
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec3 b=loadPixel(p+ivec2(0,-1)), d=loadPixel(p+ivec2(-1,0)), e=loadPixel(p), f=loadPixel(p+ivec2(1,0)), h=loadPixel(p+ivec2(0,1));
  vec3 lo=min(min(b,d),min(f,h)), hi=max(max(b,d),max(f,h));
  vec3 hitMin=min(lo,e)/max(4.0*hi,vec3(1e-6));
  vec3 hitMax=(1.0-max(hi,e))/min(4.0*lo-4.0,vec3(-1e-6));
  vec3 lobes=max(-hitMin,hitMax);
  float lobe=max(-0.1875,min(max(max(lobes.r,lobes.g),lobes.b),0.0))*exp2(-0.5);
  float bL=luma(b), dL=luma(d), eL=luma(e), fL=luma(f), hL=luma(h);
  float hiL=max(max(max(bL,dL),max(eL,fL)),hL), loL=min(min(min(bL,dL),min(eL,fL)),hL);
  float noise=clamp(abs(0.25*(bL+dL+fL+hL)-eL)/max(hiL-loL,1e-6),0.0,1.0);
  lobe *= 1.0-0.5*noise;
  color=vec4(clamp((lobe*(b+d+f+h)+e)/(4.0*lobe+1.0),0.0,1.0),1.0);
}`;
