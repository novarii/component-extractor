// _scenecap.js — 4th-pillar capture: the live Three.js scene graph + material/render state.
//
// WHY: _glcap.js captures pillars 1-3 (assets, shader source via shaderSource, uniforms/draws).
// It does NOT see the 4th pillar — which *primitive* each thing is, its material flags, helper
// objects, and how it's animated. That layer is where "the numbers all match but it looks wrong"
// bugs live (a marker that's a Sprite not a Mesh; a depth-only occluder you didn't know existed;
// a line that retracts via drawRange, not a fade). This dumps that layer exhaustively so you
// never have to *guess what to grep for* in the minified bundle.
//
// HOW: Three core fires CustomEvent('observe',{detail:this}) from the WebGLRenderer and Scene
// constructors *iff* window.__THREE_DEVTOOLS__ exists. Inject this BEFORE page scripts (same as
// _glcap.js — Page.addScriptToEvaluateOnNewDocument) so the hook is in place when Three loads.
//
// USE (after the component has mounted + rendered a few frames):
//   js("JSON.stringify(window.__scenecap())")                  // every renderer + scene
//   js("JSON.stringify(window.__scenecap('money-movement'))")  // filter renderers by canvas class
// Read `scenes[i].byType` and `scenes[i].notable` first — they call out sprites, occluders
// (colorWrite:false), depthTest:false layers, and finite (animated/partial) drawRanges at a glance.
//
// ANIMATION (e.g. a line that draws-on then retracts): a single dump is a snapshot. Call
// __scenecap() across several frames and diff each object's `geometry.drawRange` / `material.opacity`.
//
// RAW WEBGL (no Three): nothing observes here — fall back to _glcap.js's per-draw GL-state capture
// (drawArrays mode = primitive; gl.isEnabled(DEPTH_TEST), depthMask, colorMask, blendFunc per draw).
(function () {
  const cap = (window.__SCENECAP = { renderers: new Set(), scenes: new Set() });

  try {
    const dt = (window.__THREE_DEVTOOLS__ = window.__THREE_DEVTOOLS__ || new EventTarget());
    dt.addEventListener("observe", function (e) {
      const o = e && e.detail;
      if (!o || typeof o !== "object") return;
      if (o.isScene) cap.scenes.add(o);
      else if (o.isWebGLRenderer || (o.domElement && typeof o.render === "function")) cap.renderers.add(o);
    });
  } catch (e) {}

  const BLEND = { 0: "None", 1: "Normal", 2: "Additive", 3: "Subtractive", 4: "Multiply", 5: "Custom" };
  const SIDE = { 0: "Front", 1: "Back", 2: "Double" };
  const r3 = (v, n) => (v == null ? undefined : +v.toFixed(n));
  const vec = (v) => (v ? { x: r3(v.x, 4), y: r3(v.y, 4), z: r3(v.z, 4) } : undefined);

  function matInfo(m) {
    if (!m) return null;
    try {
      const o = {
        type: m.type,
        transparent: !!m.transparent, opacity: r3(m.opacity, 3),
        depthTest: m.depthTest, depthWrite: m.depthWrite, colorWrite: m.colorWrite,
        blending: BLEND[m.blending] != null ? BLEND[m.blending] : m.blending,
        side: SIDE[m.side] != null ? SIDE[m.side] : m.side,
        vertexColors: !!m.vertexColors, hasMap: !!m.map, alphaTest: m.alphaTest || undefined,
      };
      if (m.color && m.color.getHexString) o.color = "#" + m.color.getHexString();
      if (m.uniforms) o.uniformNames = Object.keys(m.uniforms); // names only; values are in _glcap.js
      return o;
    } catch (e) { return { type: m.type, error: String(e) }; }
  }

  function geoInfo(g) {
    if (!g) return null;
    try {
      const o = { type: g.type };
      if (g.drawRange) {
        const c = g.drawRange.count;
        o.drawRange = { start: g.drawRange.start, count: c === Infinity ? "all" : c };
      }
      if (g.parameters) o.parameters = g.parameters;                 // PlaneGeometry/SphereGeometry args, etc.
      if (g.attributes && g.attributes.position) o.vertexCount = g.attributes.position.count;
      if (g.index) o.indexCount = g.index.count;
      return o;
    } catch (e) { return { type: g.type, error: String(e) }; }
  }

  function objInfo(obj) {
    try {
      const o = {
        type: obj.type, name: obj.name || undefined, visible: obj.visible,
        renderOrder: obj.renderOrder || 0,
        position: vec(obj.position), scale: vec(obj.scale),
      };
      if (obj.quaternion) o.quaternion = { x: r3(obj.quaternion.x, 3), y: r3(obj.quaternion.y, 3), z: r3(obj.quaternion.z, 3), w: r3(obj.quaternion.w, 3) };
      if (obj.geometry) o.geometry = geoInfo(obj.geometry);
      if (obj.material) o.material = Array.isArray(obj.material) ? obj.material.map(matInfo) : matInfo(obj.material);
      return o;
    } catch (e) { return { type: obj.type, error: String(e) }; }
  }

  const firstMat = (o) => (Array.isArray(o.material) ? o.material[0] : o.material) || null;

  window.__scenecap = function (filter) {
    const fl = filter ? String(filter).toLowerCase() : null;
    const out = { renderers: [], scenes: [] };

    cap.renderers.forEach(function (r) {
      try {
        const el = r.domElement || {}, cls = (el.className || "").toString();
        if (fl && cls.toLowerCase().indexOf(fl) < 0) return;
        out.renderers.push({
          canvasClass: cls || "(none)",
          pixelRatio: r.getPixelRatio ? r.getPixelRatio() : undefined,
          backing: el.width != null ? [el.width, el.height] : undefined,
          css: el.clientWidth != null ? [el.clientWidth, el.clientHeight] : undefined,
          outputColorSpace: r.outputColorSpace || r.outputEncoding,
          sortObjects: r.sortObjects,
        });
      } catch (e) {}
    });

    cap.scenes.forEach(function (scene) {
      const objs = [];
      try { scene.traverse(function (obj) { if (obj !== scene) objs.push(objInfo(obj)); }); } catch (e) {}
      const byType = {};
      objs.forEach((o) => { byType[o.type] = (byType[o.type] || 0) + 1; });
      // call-outs so a reviewer can't miss a layer
      const notable = { sprites: [], occluders: [], depthTestOff: [], animatedExtent: [] };
      const EXTENT = /range|segment|visible|progress|reveal|draw|retract|trim|dash/i;
      objs.forEach((o) => {
        if (o.type === "Sprite") notable.sprites.push(o.name || o.type);
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (m && m.colorWrite === false) notable.occluders.push(o.type + (o.name ? ":" + o.name : ""));
        if (m && m.depthTest === false) notable.depthTestOff.push(o.type + (o.name ? ":" + o.name : ""));
        // extent animation = a draw/show-on mechanism (so exits may be a RETRACT, not a fade):
        // either a finite geometry.drawRange OR a range/segment-style shader uniform (fat lines).
        const finiteDR = o.geometry && o.geometry.drawRange && o.geometry.drawRange.count !== "all";
        const extentUniform = m && m.uniformNames && m.uniformNames.filter((u) => EXTENT.test(u));
        if (finiteDR || (extentUniform && extentUniform.length))
          notable.animatedExtent.push(o.type + (extentUniform && extentUniform.length ? " via " + extentUniform.join("/") : " via drawRange"));
      });
      out.scenes.push({ objectCount: objs.length, byType: byType, notable: notable, objects: objs });
    });

    if (!out.renderers.length && !out.scenes.length)
      out._hint = "no Three observed — page may not use Three.js, or the hook wasn't injected before page scripts. For raw WebGL use _glcap.js per-draw GL-state capture.";
    return out;
  };
})();
