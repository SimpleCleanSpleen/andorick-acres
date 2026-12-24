import * as THREE from 'three';
// Every solid surface in town shares one physically based material. Each vertex says what it is made of
// (`mt`), how big that surface is in metres (`tuv`) and its average colour; the texture adds the detail.
const LAYERS = [ // name, metres per tile, average colour of the texture (linear), bump strength
  ['paint', 2, [.711, .711, .711], .6], ['brick', 1.624, [.255, .127, .09], 1], ['siding', 1.6, [.64, .64, .64], 1], ['shingle', 2.24, [.304, .29, .28], 1], ['concrete', 3, [.444, .418, .374], 1],
  ['boards', 1.4, [.358, .271, .193], 1], ['asphalt', 4, [.063, .061, .06], 1], ['grass', 2.4, [.097, .121, .028], 1], ['mulch', 1.3, [.078, .038, .019], 1], ['bark', 1, [.19, .157, .115], 1],
  ['stone', 2.4, [.282, .239, .175], 1], ['metal', 2, [.589, .589, .589], .6], ['stucco', 1.6, [.605, .592, .565], .7], ['cloth', .22, [.529, .529, .529], .5], ['denim', .22, [.301, .344, .391], .7]];
export const ID = Object.fromEntries(LAYERS.map((l, i) => [l[0], i])); ID.glass = 15; ID.gloss = 16; ID.chrome = 17; ID.skin = 18; ID.rubber = 19; ID.window = 20; ID.wood = 5;
const tagged = new Map();
// A colour that knows what it is made of: mt('brick', '#a35c45').
export function mt(what, col = '#ffffff') { const k = what + (col.isColor ? col.getHexString() : col); let c = tagged.get(k); if (!c) { c = new THREE.Color(col); c.m = ID[what]; tagged.set(k, c); } return c; }
export const shared = { matC: { value: null }, matN: { value: null }, time: { value: 0 }, wet: { value: 0 }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, night: { value: 0 }, lamps: { value: 0 }, lampMap: { value: null }, noiseT: { value: null }, lampArea: { value: new THREE.Vector4(0, 0, 1, 1) } };
// Light from street lamps, porches and shop lots: a map of the whole place says how bright it is, and the way the brightness changes says where from.
export function lampLit(s, amount = 1, own = true) {
  if (own) for (const k of ['night', 'lampMap', 'lampArea']) s.uniforms[k] = shared[k];
  s.fragmentShader = s.fragmentShader.replace('#include <common>', (own ? 'uniform float night;' : '') + 'uniform sampler2D lampMap;uniform vec4 lampArea;\n#include <common>').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  if(night>.01){vec3 wp=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz,wn=(vec4(normal,0.)*viewMatrix).xyz;vec2 lu=(wp.xz-lampArea.xy)/lampArea.zw,e=vec2(1.3)/lampArea.zw;vec3 E=texture2D(lampMap,lu).rgb;
    if(E.r>.012){vec2 gr=vec2(texture2D(lampMap,lu+vec2(e.x,0.)).r-texture2D(lampMap,lu-vec2(e.x,0.)).r,texture2D(lampMap,lu+vec2(0.,e.y)).r-texture2D(lampMap,lu-vec2(0.,e.y)).r)/E.r;vec3 to=normalize(vec3(gr.x,.32,gr.y));reflectedLight.indirectDiffuse+=E*E*night*${(amount * 1.15).toFixed(2)}*max(0.,dot(wn,to)*.8+.2)*diffuseColor.rgb;}}`);
}

export async function loadMaterials(renderer, small) {
  const N = small ? 512 : 1024, n = LAYERS.length, C = new Uint8Array(N * N * 4 * n), B = new Uint8Array(N * N * 4 * n), cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d', { willReadFrequently: true });
  const get = async f => { const r = await fetch('assets/tex/' + (small ? 'small/' : '') + f); if (!r.ok) throw Error(f + ' ' + r.status); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); };
  const im = await Promise.all(LAYERS.flatMap(l => [get(l[0] + '.webp'), get(l[0] + '_n.jpg')]));
  im.forEach((b, i) => { g.drawImage(b, 0, 0, N, N); (i % 2 ? B : C).set(g.getImageData(0, 0, N, N).data, (i >> 1) * N * N * 4); b.close(); });
  const tex = (d, srgb) => { const t = new THREE.DataArrayTexture(d, N, N, n); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; return t; };
  shared.matC.value = tex(C, true); shared.matN.value = tex(B, false);
}

{ let s = 7; const N = 256, d = new Uint8Array(N * N); for (let i = 0; i < d.length; i++) { s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x6d2b79f5 | 0; d[i] = (s ^ s >>> 12) >>> 8 & 255; } const t = shared.noiseT.value = new THREE.DataTexture(d, N, N, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; }
export const noise = `uniform sampler2D noiseT;
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=p-i;return texture2D(noiseT,(i+f*f*(3.-2.*f)+.5)/256.).r;}
float vnh(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
`;
const F = v => (+v).toFixed(4);
export const matGLSL = `precision highp sampler2DArray;uniform sampler2DArray matC,matN;uniform float time,night,lamps;
const float MS[15]=float[15](${LAYERS.map(l => F(l[1])).join(',')});const float MB[15]=float[15](${LAYERS.map(l => F(l[3])).join(',')});
const vec3 MA[15]=vec3[15](${LAYERS.map(l => `vec3(${l[2].map(F).join(',')})`).join(',')});
vec3 bump(vec3 n,vec3 p,vec2 uv,vec3 t){vec3 a=dFdx(p),b=dFdy(p);vec2 s=dFdx(uv),r=dFdy(uv);vec3 q=cross(b,n),w=cross(n,a),T=q*s.x+w*r.x,B=q*s.y+w*r.y;float d=max(dot(T,T),dot(B,B));return d<=0.?n:normalize((T*t.x+B*t.y)*inversesqrt(d)+n*t.z);}
`;
// ---- the shared surface material
export function pbr(o = {}) {
  const { leafy, packed, glass, ...rest } = o, m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide, ...rest });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute ${packed ? 'vec4 cm' : 'float mt'};attribute vec2 tuv;flat varying float vMt;varying vec2 vTuv;varying vec3 vWP;`)
      .replace('#include <color_vertex>', packed ? '#include <color_vertex>\n#ifdef USE_COLOR\nvColor=cm.rgb*cm.rgb;\n#endif' : '#include <color_vertex>')
      .replace('#include <project_vertex>', `#include <project_vertex>
      vMt=${packed ? 'floor(cm.a*255.+.5)' : 'mt'};vTuv=tuv;{vec4 w=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nw=instanceMatrix*w;\n#endif\nvWP=(modelMatrix*w).xyz;}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nflat varying float vMt;varying vec2 vTuv;varying vec3 vWP;' + matGLSL + noise)
      .replace('#include <color_fragment>', `#include <color_fragment>
      int L=int(vMt+.5);vec3 winLight=vec3(0.);float pane=0.;vec3 bumpT=vec3(0.,0.,1.);float rough=.5,metal=0.;
      if(L<15){vec3 u=vec3(vTuv.x,-vTuv.y,0.)/MS[L];u.z=float(L);vec3 c=texture(matC,u).rgb,n=texture(matN,u).rgb;float big=vn(vWP.xz*.6+vWP.y*.7)*.6+vn(vWP.xz*2.3+vWP.y*1.9)*.4;
        diffuseColor.rgb*=c/MA[L]*(.93+.14*big);bumpT=vec3((n.xy*2.-1.)*MB[L],1.);bumpT.z=sqrt(max(.05,1.-dot(bumpT.xy,bumpT.xy)));rough=n.z;if(L==11)metal=.55;}
      else if(L==15){rough=.05;metal=.9;diffuseColor.rgb=diffuseColor.rgb*.35+.105;}else if(L==16)rough=.28;else if(L==17){rough=.16;metal=1.;}else if(L==18){rough=.52;}else if(L==20){ // window: curtains, blinds and a dim room, behind reflective glass
        vec3 q=vec3(.5);\n#if defined(USE_COLOR)||defined(USE_INSTANCING_COLOR)\nq=vColor;\n#endif\nvec2 u=vTuv;float side=min(u.x,1.-u.x);float cw=.10+.22*q.r,fold=.75+.25*sin(u.x*95.+q.g*40.)*sin(u.x*41.);float cur=smoothstep(cw,cw-.03,side)*step(.35,q.g);float bl=step(1.-u.y,(.15+.75*fract(q.r*7.))*step(.45,fract(q.g*5.)));
        float slat=.72+.28*smoothstep(.2,.5,abs(fract(u.y*26.)-.5));vec3 room=vec3(.020,.018,.016)*(1.1-.6*u.y);vec3 cloth=mix(vec3(.42,.39,.34),mix(vec3(.30,.34,.36),vec3(.40,.31,.25),fract(q.b*3.)),.45)*fold;vec3 c=mix(room,vec3(.46,.45,.42)*slat,bl);c=mix(c,cloth,cur);
        winLight=(c*1.5+vec3(.16,.14,.11)*(1.-max(cur,bl)))*vec3(1.,.66,.33)*step(.52,q.b)*lamps*1.5;diffuseColor.rgb=c*.30;rough=.05;metal=0.;pane=1.;}
      else rough=.86;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rough*roughness;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=max(metal,metalness);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=winLight;').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif(pane>.5)material.specularColor=vec3(.115);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif(L<15)normal=bump(normal,-vViewPosition,vTuv,bumpT);' + (o.glass ? 'normal=normalize(normal+(vec3(vn(vWP.xy*1.7+vWP.z),vn(vWP.zy*1.9+3.),vn(vWP.xz*1.5+7.))-.5)*.035);' : ''));
  };
  { const f = m.onBeforeCompile; m.onBeforeCompile = s => { f(s); lampLit(s, 1, false); }; }
  m.customProgramCacheKey = () => 'pbr' + (o.glass ? 1 : 0) + (packed ? 'p' : ''); return m;
}
export const paintJob = o => { const m = new THREE.MeshPhysicalMaterial({ roughness: .42, metalness: .35, clearcoat: 1, clearcoatRoughness: .04, side: THREE.DoubleSide, ...o }); m.onBeforeCompile = s => lampLit(s); m.customProgramCacheKey = () => 'paintjob'; return m; };

// ---- engine-wide shader changes: two nested shadow maps for one sun, and light shining through leaves
export function patchLights() {
  const C = THREE.ShaderChunk, swap = (k, a, b) => { if (!C[k].includes(a)) throw Error('shader chunk ' + k); C[k] = C[k].replace(a, b); };
  const s = C.lights_fragment_begin, a = s.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = s.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  C.lights_fragment_begin = s.slice(0, a) + `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  { getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  if ( receiveShadow ) { vec2 e = abs( vDirectionalShadowCoord[ 0 ].xy - .5 ) * 2.; float k = smoothstep( .84, .97, max( e.x, e.y ) ), s0 = 1., s1 = 1.;
    if ( k < 1. ) s0 = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, 1., directionalLightShadows[ 0 ].shadowBias, 1., vDirectionalShadowCoord[ 0 ] );
    if ( k > 0. ) s1 = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, 1., directionalLightShadows[ 1 ].shadowBias, 1., vDirectionalShadowCoord[ 1 ] );
    directLight.color *= mix( s0, s1, k ); }
  #endif
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #ifdef LEAFY
  { float back = max( 0., dot( -geometryNormal, directLight.direction ) ), thru = pow( max( 0., dot( geometryViewDir, -directLight.direction ) ), 5. );
    reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3( 1.15, 1.2, .5 ) * ( back * .24 + thru * .24 ) * RECIPROCAL_PI * LEAFY; }
  #endif
  }
#endif
` + s.slice(b);
  // smooth 3x3 filter with bilinear weights
  const p = C.shadowmap_pars_fragment, i = p.indexOf('float getShadow('), j = p.lastIndexOf('#endif');
  C.shadowmap_pars_fragment = p.slice(0, i) + `float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
    vec3 c = shadowCoord.xyz / shadowCoord.w; c.z += shadowBias; if ( c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. || c.z > 1. ) return 1.;
    vec2 t = 1. / shadowMapSize, q = c.xy * shadowMapSize - .5, f = fract( q ); vec2 b = ( floor( q ) + .5 ) * t; float r[16];
    for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) r[ y * 4 + x ] = texture2DCompare( shadowMap, b + vec2( float( x ) - 1., float( y ) - 1. ) * t, c.z );
    vec4 w = vec4( 1. - f.x, 1., 1., f.x ), h = vec4( 1. - f.y, 1., 1., f.y ); float s = 0.;
    for ( int y = 0; y < 4; y ++ ) s += h[ y ] * dot( w, vec4( r[ y * 4 ], r[ y * 4 + 1 ], r[ y * 4 + 2 ], r[ y * 4 + 3 ] ) );
    return s / 9.;
  }
  ` + p.slice(j);
  // surfaces are two-sided, so push the shadow lookup out on whichever side the sun is
  swap('shadowmap_vertex', 'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );', 'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * -sign( dot( shadowWorldNormal, vec3( directionalShadowMatrix[ i ][ 0 ][ 2 ], directionalShadowMatrix[ i ][ 1 ][ 2 ], directionalShadowMatrix[ i ][ 2 ][ 2 ] ) ) ) * directionalLightShadows[ i ].shadowNormalBias, 0 );');
}
