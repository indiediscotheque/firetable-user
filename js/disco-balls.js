/**
 * disco-balls.js — mirror balls over the stage, and their light on it (loaded
 * by js/stage-fx.js on first use).
 *
 * Seven balls of different sizes (five on a narrow stage) hang on wires from
 * above it, each turning at its own pace. Everything is worked out from the
 * mirrors themselves, in a WebGL shader:
 *   - A ball is rows of small flat mirrors. Each reflects the dark room and two
 *     lamps in the song's colours from its own angle, so they flash one after another as the
 *     ball turns, with a glint on the one that throws a lamp straight at you.
 *   - The spots on the stage are those same lamps off those same mirrors: for
 *     every point of the back wall and the floor, the mirror that would have to
 *     send the light there is found, and the point is lit if there is one. So
 *     the spots sweep, spread and stretch away from their ball as real ones do.
 * The light is added to what's on the stage (the video, the DJs) and the rest
 * is dimmed a little, as the house lights would be.
 *
 * A machine that can't keep up gets fewer pixels, never a slow page; one
 * without WebGL has no balls. The canvas goes when the last ball is up.
 */
firetable.discoBalls = (function () {
  "use strict";
  var box = null, still = null; // the stage's layer, and whether motion is turned down (use())
  // where each hangs (across), its radius (of the stage's size), how far down its middle is, its rows of mirrors, turns a minute, when it starts down
  var WIDE = [
    { x: 0.5, r: 0.15, y: 0.29, rows: 24, rpm: 3.2, wait: 0 },
    { x: 0.25, r: 0.1, y: 0.4, rows: 18, rpm: -4.1, wait: 0.35 },
    { x: 0.735, r: 0.115, y: 0.42, rows: 20, rpm: 3.7, wait: 0.2 },
    { x: 0.105, r: 0.078, y: 0.22, rows: 15, rpm: 5.2, wait: 0.7 },
    { x: 0.375, r: 0.05, y: 0.17, rows: 11, rpm: 6.4, wait: 0.95 },
    { x: 0.625, r: 0.062, y: 0.19, rows: 13, rpm: -5.6, wait: 0.6 },
    { x: 0.875, r: 0.068, y: 0.25, rows: 14, rpm: -4.8, wait: 0.85 }
  ];
  var NARROW = [WIDE[0], WIDE[1], WIDE[2], WIDE[3], WIDE[6]];
  var DOWN = 3.2, UP = 2.4; // seconds
  var LAMPS = [[-0.62, 0.3, 0.72], [0.58, 0.42, 0.7]]; // towards each lamp: out front, left and right, above
  var MAX_PIXELS = 1100000;

  var VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  var FRAG = [
    "precision highp float;",
    "#define PI 3.14159265",
    "uniform vec2 size;uniform float scale,dim;",
    "uniform vec4 ball[7];uniform float rows[7];uniform vec3 lamp[2];uniform vec3 tone[2];uniform vec2 glint[7];uniform vec2 spin[7];",
    "float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}",
    "vec3 turn(vec3 n,vec2 a){return vec3(n.x*a.y+n.z*a.x,n.y,n.z*a.y-n.x*a.x);}",
    // the mirror under direction n: its own direction, where in it n falls, and which it is
    "vec3 tile(vec3 n,float r,out vec2 at,out vec2 id){",
    " float v=(asin(clamp(n.y,-1.,1.))/PI+.5)*r,row=min(floor(v),r-1.),lat=((row+.5)/r-.5)*PI;",
    " float cols=max(4.,floor(2.*r*cos(lat))),u=(atan(n.x,n.z)/(2.*PI)+.5)*cols,col=min(floor(u),cols-1.);",
    " float lon=((col+.5)/cols-.5)*2.*PI;at=vec2(u-col,v-row);id=vec2(col,row);",
    " return vec3(sin(lon)*cos(lat),sin(lat),cos(lon)*cos(lat));}",
    // the room as a mirror sees it: silver and dark shapes, the lit stage below, the lamps
    "vec3 room(vec3 d){",
    " float band=.5+.5*sin(d.x*7.+d.y*3.);",
    " vec3 c=mix(vec3(.1,.11,.14),vec3(.78,.81,.88),smoothstep(-.6,.8,d.z+d.y*.5)*band);",
    " c+=mix(tone[0],tone[1],.5+.5*d.x)*(.14+.4*smoothstep(.2,-.8,d.y));",
    " for(int j=0;j<2;j++){float a=max(dot(d,lamp[j]),0.);c+=tone[j]*(pow(a,8.)*.7+pow(a,70.)*4.);}",
    " return c;}",
    "void main(){",
    " vec2 q=vec2(gl_FragCoord.x,size.y*scale-gl_FragCoord.y)/scale;",
    " float S=min(size.x*.6,size.y),D=S*.62,horizon=size.y*.8;",
    // the surface behind the glass: the back wall, then the floor coming forward
    " float f=max(0.,q.y-horizon)/(size.y-horizon);",
    " vec3 spot=vec3(q.x,-min(q.y,horizon+(q.y-horizon)*.35),-D+f*D*1.5);",
    " vec3 light=vec3(0.);vec3 star=vec3(0.);float a=0.;vec3 solid=vec3(0.);",
    " for(int i=0;i<7;i++){",
    "  float r=ball[i].z;if(r<=0.)continue;",
    "  vec2 c=ball[i].xy;float up=ball[i].w;vec3 to=spot-vec3(c.x,-c.y,0.);float far=length(to);vec3 d=to/far;",
    "  float reach=up/(1.+far*far/(S*S)*.55)*(.35+4.5*r/S);",
    "  for(int j=0;j<2;j++){",
    "   vec3 half_=d+lamp[j];float away=smoothstep(.45,.95,length(half_));if(away<=0.)continue;", // (behind the ball: its own shadow)
    "   vec2 at,id;vec3 n=tile(turn(normalize(half_),spin[i]),rows[i],at,id);",
    "   n=turn(n,vec2(-spin[i].x,spin[i].y));",
    "   float off=length(2.*dot(n,lamp[j])*n-lamp[j]-d),w=.5/rows[i];",
    "   float h=hash(id+float(i)*17.);",
    "   light+=tone[j]*reach*away*(smoothstep(w,w*.6,off)+.16*smoothstep(w*2.4,0.,off))*(.06+.94*smoothstep(.62,.95,h));",
    "  }",
    "  vec2 e=q-c;float l=length(e);",
    // the glow around it, and a star on the mirror that has the lamp
    "  light+=(tone[0]+tone[1])*.05*up*exp(-max(l-r,0.)/(r*.55));",
    "  for(int j=0;j<2;j++){",
    "   vec2 g=normalize(lamp[j]+vec3(0.,0.,1.)).xy*r;vec2 s=abs(e-vec2(g.x,-g.y))/r;",
    "   float rays=exp(-s.x*3.2-s.y*38.)+exp(-s.y*3.2-s.x*38.)+1.1*exp(-dot(s,s)*70.);",
    "   star+=(tone[j]*.5+.5)*rays*(j==0?glint[i].x:glint[i].y)*up;",
    "  }",
    // the wire, the cap, the ball
    "  float wire=(1.-smoothstep(.5,1.2,abs(e.x)))*step(e.y,-r);",
    "  float cap=(1.-smoothstep(r*.15,r*.15+1.,abs(e.x)))*step(-r*1.13,e.y)*step(e.y,-r*.9);",
    "  solid=mix(solid,vec3(.32),wire*.8);a=max(a,wire*.8);",
    "  solid=mix(solid,vec3(.2+.5*(1.-abs(e.x/(r*.15)+.3))),cap);a=max(a,cap);",
    "  if(l<r+1.){",
    "   vec2 u=e/r;float z=sqrt(max(0.,1.-dot(u,u)));vec3 n=vec3(u.x,-u.y,z);vec2 at,id;",
    "   vec3 m=tile(turn(n,spin[i]),rows[i],at,id);float h=hash(id+float(i)*17.);",
    // no two mirrors are glued on quite alike
    "   m=normalize(m+(vec3(h,hash(id+3.1),hash(id+7.7))-.5)*.09);",
    "   m=turn(m,vec2(-spin[i].x,spin[i].y));",
    "   vec3 col=room(reflect(vec3(0.,0.,-1.),m))*(.55+.75*h);",
    "   float px=rows[i]/(r*PI)/max(z,.25);vec2 b=min(at,1.-at);",
    "   col*=mix(.3,1.,smoothstep(.0,.05+px*.7,min(b.x,b.y)));",
    "   col*=.35+.65*pow(z,.4);col*=.86+.24*n.y;",
    "   float in1=1.-smoothstep(r-.6,r+.6,l);solid=mix(solid,col,in1);a=max(a,in1);",
    "  }",
    " }",
    // (alpha covers, colour adds: the light has none of its own)
    " light=light*(1.-.8*a)/(1.+.3*light)+star;",
    " gl_FragColor=vec4(min(solid*a+light,1.),max(a,dim*(1.-a)));",
    "}"
  ].join("\n");

  var canvas = null, gl = null, at = {}, list = WIDE, frame = 0, last = 0, clock = 0, slow = 0, frames = 0, quality = 1, w = 0, h = 0, scale = 1;
  var going = "up", since = 0, broken = false;
  var tone = [1, 1, 1, 1, 1, 1], shown = null; // the two lamps' colours: what they're to be, and as they are on the way there

  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error("disco balls: " + gl.getShaderInfoLog(s));
    return s;
  }

  function setUp() {
    canvas = document.createElement("canvas");
    canvas.className = "fx-balls";
    gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) return false;
    var prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
    ["size", "scale", "dim", "ball", "rows", "lamp", "tone", "glint", "spin"].forEach(function (n) { at[n] = gl.getUniformLocation(prog, n); });
    // the graphics card was reset, or taken: they come back at the next change
    canvas.addEventListener("webglcontextlost", tearDown);
    box.insertBefore(canvas, box.firstChild);
    resize();
    return true;
  }

  function tearDown() {
    cancelAnimationFrame(frame);
    frame = 0;
    going = "up";
    if (!canvas) return;
    canvas.removeEventListener("webglcontextlost", tearDown);
    var ext = gl && gl.getExtension("WEBGL_lose_context");
    canvas.remove();
    if (ext) ext.loseContext();
    canvas = gl = shown = null;
  }

  function resize() {
    if (!canvas) return;
    w = box.clientWidth;
    h = box.clientHeight;
    if (!w || !h) return;
    list = w / h < 1.25 || w < 480 ? NARROW : WIDE;
    scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * h))) * quality;
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (still.matches) draw();
  }

  /** How far down a ball is (0 above the stage, 1 in its place): down with a small bounce on its wire, up gathering speed. */
  function lowered(b) {
    if (still.matches) return going === "down" ? 1 : 0;
    var t = clock - since;
    if (going === "down") {
      var k = Math.max(0, (t - b.wait) / DOWN);
      return k <= 0 ? 0 : 1 - Math.exp(-5.2 * k) * Math.cos(k * 6.5);
    }
    var u = Math.max(0, Math.min(1, (t - b.wait * 0.5) / UP));
    return 1 - u * u * (1.6 * u - 0.6);
  }

  function unit(v) { var l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }

  /** 0 to 1: how squarely a mirror of the ball throws the lamp straight out at you just now (as the shader's tile()). */
  function glintOf(b, turn, lampDir) {
    var n = unit([lampDir[0], lampDir[1], lampDir[2] + 1]), s = Math.sin(turn), c = Math.cos(turn);
    var x = n[0] * c + n[2] * s, z = n[2] * c - n[0] * s;
    var row = Math.floor((Math.asin(n[1]) / Math.PI + 0.5) * b.rows), lat = ((row + 0.5) / b.rows - 0.5) * Math.PI;
    var cols = Math.max(4, Math.floor(2 * b.rows * Math.cos(lat)));
    var u = (Math.atan2(x, z) / (2 * Math.PI) + 0.5) * cols, off = Math.abs(u - Math.floor(u) - 0.5) * 2;
    return Math.pow(Math.max(0, 1 - off), 2.2);
  }

  /** A CSS colour as a lamp's light: [r, g, b], as bright as it goes, with a little white in it. */
  function lampOf(css) {
    var g = document.createElement("canvas").getContext("2d");
    g.fillStyle = "#ffffff";
    g.fillStyle = css || "#ffffff"; // (one it can't read leaves it white)
    var n = parseInt(g.fillStyle.slice(1, 7), 16), rgb = [n >> 16 & 255, n >> 8 & 255, n & 255], top = Math.max(rgb[0], rgb[1], rgb[2], 1);
    return rgb.map(function (v) { return 0.12 + 0.88 * v / top; });
  }

  /** The lamps' colours now: over a second or so from the last song's to this one's, never a flash. */
  function tones(dt) {
    var k = still.matches ? 1 : 1 - Math.exp(-2.2 * dt);
    shown = shown ? shown.map(function (v, n) { return v + (tone[n] - v) * k; }) : tone.slice();
    return shown;
  }

  function draw(dt) {
    if (!gl || !w || !h) return;
    var S = Math.min(w * 0.6, h), balls = [], rows = [], glints = [], spins = [], most = 0;
    var lampAt = LAMPS.map(unit);
    for (var i = 0; i < 7; i++) {
      var b = list[i];
      if (!b) { balls.push(0, 0, 0, 0); rows.push(1); glints.push(0, 0); spins.push(0, 1); continue; }
      var r = b.r * S, k = lowered(b), turn = (still.matches ? 1 : clock) * b.rpm * Math.PI / 30 + i;
      var swing = still.matches ? 0 : Math.sin(clock * 0.8 + i * 2) * r * 0.035;
      balls.push(b.x * w + swing, -r * 1.4 + (b.y * h + r * 1.4) * k, r, Math.max(0, Math.min(1, k * 1.4 - 0.4)));
      rows.push(b.rows);
      glints.push(glintOf(b, turn, lampAt[0]), glintOf(b, turn, lampAt[1]));
      spins.push(Math.sin(turn), Math.cos(turn));
      most = Math.max(most, k);
    }
    gl.uniform2f(at.size, w, h);
    gl.uniform1f(at.scale, scale);
    gl.uniform1f(at.dim, 0.3 * Math.max(0, Math.min(1, most)));
    gl.uniform4fv(at.ball, balls);
    gl.uniform1fv(at.rows, rows);
    gl.uniform3fv(at.lamp, lampAt[0].concat(lampAt[1]));
    gl.uniform3fv(at.tone, tones(dt || 0));
    gl.uniform2fv(at.glint, glints);
    gl.uniform2fv(at.spin, spins);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Frames that keep coming late: fewer pixels, down to a third. */
  function keepUp(ms) {
    frames++;
    if (ms > 30) slow++;
    if (frames < 45) return;
    if (slow > 22 && quality > 0.34) { quality = Math.max(0.33, quality * 0.7); resize(); }
    frames = slow = 0;
  }

  function tick(t) {
    var ms = last ? t - last : 16;
    last = t;
    clock += Math.min(ms, 250) / 1000;
    if (going === "up" && clock - since > UP + 0.6) return tearDown();
    if (ms < 1000) keepUp(ms);
    draw(Math.min(ms, 250) / 1000);
    frame = requestAnimationFrame(tick);
  }

  function go(way) {
    if (going === way) return;
    going = way;
    since = clock;
  }

  return {
    /** Where they hang, and the reduced-motion setting (a MediaQueryList). */
    use: function (layer, reduced) { box = layer; still = reduced; return this; },
    /** Down they come (nothing if they're down already). */
    lower: function () {
      if (broken) return;
      if (!canvas) {
        try { broken = !setUp(); } catch (e) { broken = true; if (window.reportError) reportError(e); }
        if (broken) return tearDown();
      }
      go("down");
      if (still.matches) { cancelAnimationFrame(frame); frame = 0; draw(); } else if (!frame) { last = 0; frame = requestAnimationFrame(tick); }
    },
    /** And back up; the canvas goes once they're out of sight. */
    raise: function () {
      if (!canvas) return;
      if (still.matches) return tearDown();
      go("up");
      if (!frame) { last = 0; frame = requestAnimationFrame(tick); }
    },
    /** The lamps' colours, as CSS ([one, two]; without a second, a paler shade of the first). */
    tint: function (two) {
      var a = lampOf(two[0]);
      tone = a.concat(two[1] ? lampOf(two[1]) : a.map(function (v) { return 0.55 + 0.45 * v; }));
      if (still.matches && canvas) draw();
    },
    resize: resize
  };
})();
