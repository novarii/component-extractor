// GL + worker capture hook — injected via Page.addScriptToEvaluateOnNewDocument
// (runs before page scripts). The money-movement globe renders on the MAIN thread,
// so wrapping the WebGL2 prototype here catches its real uniforms; the only worker
// (dotGeneration.worker.js) is pure compute, so we grab its input config too.
(function () {
  const cap = (window.__cap = { ctx: {}, programs: {}, uniforms: {}, draws: {}, workerMsgs: [] });

  // ---- key every webgl context by its canvas className ----
  const _getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type) {
    const ctx = _getContext.apply(this, arguments);
    try {
      if (ctx && /webgl/.test(type)) {
        ctx.__cls = this.className || "(no-class)";
        cap.ctx[ctx.__cls] = { type, w: this.width, h: this.height };
      }
    } catch (e) {}
    return ctx;
  };
  const K = (gl) => gl.__cls || "?";

  // Convenience grouping key for a program, from universal GLSL signatures (NOT one site's
  // varying names). Labels only group captured uniforms for readability — never load-bearing,
  // so "prog<n>" for the unmatched rest is fine. Add target-specific patterns in your run if useful.
  function label(srcs) {
    const s = srcs.join("\n");
    if (/gl_PointSize/.test(s)) return "points";          // point cloud (dots/particles)
    if (/fresnel/i.test(s)) return "fresnel";             // rim/glow shell (common technique)
    return "prog" + (label._n = (label._n || 0) + 1);
  }

  function wrap(proto) {
    if (!proto) return;
    const _shaderSource = proto.shaderSource;
    proto.shaderSource = function (shader, src) {
      try { shader.__src = src; } catch (e) {}
      return _shaderSource.apply(this, arguments);
    };
    const _attachShader = proto.attachShader;
    proto.attachShader = function (program, shader) {
      try { (program.__shaders = program.__shaders || []).push(shader); } catch (e) {}
      return _attachShader.apply(this, arguments);
    };
    const _linkProgram = proto.linkProgram;
    proto.linkProgram = function (program) {
      const r = _linkProgram.apply(this, arguments);
      try {
        const k = K(this);
        const srcs = (program.__shaders || []).map((s) => s.__src || "");
        const lab = label(srcs);
        const list = (cap.programs[k] = cap.programs[k] || []);
        program.__id = k + "#" + list.length;
        program.__label = lab;
        list.push({ id: program.__id, label: lab });
      } catch (e) {}
      return r;
    };
    const _getUL = proto.getUniformLocation;
    proto.getUniformLocation = function (program, name) {
      const loc = _getUL.apply(this, arguments);
      try { if (loc) { loc.__name = name; loc.__lab = program.__label; loc.__cls = K(this); } } catch (e) {}
      return loc;
    };
    function rec(gl, loc, val) {
      try {
        if (!loc || !loc.__name) return;
        const k = K(gl);
        const store = (cap.uniforms[k] = cap.uniforms[k] || {});
        const lab = (store[loc.__lab] = store[loc.__lab] || {});
        lab[loc.__name] = ArrayBuffer.isView(val) || Array.isArray(val) ? Array.from(val) : val;
      } catch (e) {}
    }
    ["uniform1f", "uniform2f", "uniform3f", "uniform4f", "uniform1i", "uniform2i", "uniform3i", "uniform4i"].forEach((m) => {
      const o = proto[m]; if (!o) return;
      proto[m] = function (loc) { rec(this, loc, [].slice.call(arguments, 1)); return o.apply(this, arguments); };
    });
    ["uniform1fv", "uniform2fv", "uniform3fv", "uniform4fv", "uniform1iv",
     "uniformMatrix2fv", "uniformMatrix3fv", "uniformMatrix4fv"].forEach((m) => {
      const o = proto[m]; if (!o) return;
      proto[m] = function (loc) { rec(this, loc, arguments[arguments.length - 1]); return o.apply(this, arguments); };
    });
    const _da = proto.drawArrays;
    proto.drawArrays = function (mode, first, count) {
      try { const d = (cap.draws[K(this)] = cap.draws[K(this)] || {}); const kk = "arr:" + count; d[kk] = (d[kk] || 0) + 1; } catch (e) {}
      return _da.apply(this, arguments);
    };
    const _de = proto.drawElements;
    if (_de) proto.drawElements = function (mode, count) {
      try { const d = (cap.draws[K(this)] = cap.draws[K(this)] || {}); const kk = "el:" + count; d[kk] = (d[kk] || 0) + 1; } catch (e) {}
      return _de.apply(this, arguments);
    };
  }
  wrap(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
  wrap(window.WebGLRenderingContext && WebGLRenderingContext.prototype);

  // ---- worker input config (main thread posts the generation params) ----
  function sani(m) {
    if (m && typeof m === "object") {
      const o = {};
      for (const k in m) {
        const v = m[k];
        if (ArrayBuffer.isView(v)) o[k] = "<" + v.constructor.name + " len=" + v.length + ">";
        else if (v && v.byteLength !== undefined) o[k] = "<ArrayBuffer " + v.byteLength + ">";
        else o[k] = v;
      }
      return o;
    }
    return m;
  }
  const OW = window.Worker;
  if (OW) {
    window.Worker = function (url, opts) {
      const w = new OW(url, opts);
      try {
        const u = String(url);
        const _pm = w.postMessage.bind(w);
        w.postMessage = function (msg, transfer) {
          try { cap.workerMsgs.push({ url: u.slice(-60), msg: sani(msg) }); } catch (e) {}
          return _pm(msg, transfer);
        };
      } catch (e) {}
      return w;
    };
    window.Worker.prototype = OW.prototype;
  }
})();
