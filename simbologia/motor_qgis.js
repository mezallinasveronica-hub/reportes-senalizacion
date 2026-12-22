// MOTOR DE SIMBOLOGÍA QGIS EN EL NAVEGADOR (prueba, 2026-12-18)
// Ella: "un HTML puede reproducir la simbología de QGIS, así trabaja el motor de QGIS". Este archivo ejecuta las MISMAS
// reglas del proyecto QGIS (símbolos volcados a JSON con sus expresiones) en un <canvas>:
//  - intérprete de expresiones QGIS (CASE, operadores, campos, @variables, funciones geométricas y de arreglos);
//  - capas de símbolo: SimpleLine, SimpleFill, SimpleMarker, SvgMarker, EllipseMarker, MarkerLine, GeometryGenerator,
//    con sus propiedades definidas por datos (color, ancho, tamaño, ángulo, activar capa…).
// Las coordenadas son las de la capa (EPSG:3857), como en el proyecto.
(function (global) {
  "use strict";
  // ------------------------------------------------------------------------------------------- 1. EXPRESIONES
  function lexer(src) {
    const t = []; let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === "'") { let s = ""; i++; while (i < src.length) { if (src[i] === "'" && src[i + 1] === "'") { s += "'"; i += 2; } else if (src[i] === "'") { i++; break; } else s += src[i++]; } t.push({ k: "str", v: s }); continue; }
      if (c === '"') { let s = ""; i++; while (i < src.length && src[i] !== '"') s += src[i++]; i++; t.push({ k: "campo", v: s }); continue; }
      if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] || ""))) { const m = /^[0-9]*\.?[0-9]+(e[+-]?[0-9]+)?/i.exec(src.slice(i)); t.push({ k: "num", v: parseFloat(m[0]) }); i += m[0].length; continue; }
      if (c === "@" || c === "$") { const m = /^[@$][A-Za-z_][A-Za-z_0-9]*/.exec(src.slice(i)); t.push({ k: c === "@" ? "var" : "dolar", v: m[0].slice(1) }); i += m[0].length; continue; }
      if (/[A-Za-z_]/.test(c)) { const m = /^[A-Za-z_][A-Za-z_0-9]*/.exec(src.slice(i)); const w = m[0], W = w.toUpperCase();
        if (["CASE", "WHEN", "THEN", "ELSE", "END", "AND", "OR", "NOT", "IN", "IS", "NULL", "TRUE", "FALSE", "LIKE", "ILIKE"].includes(W)) t.push({ k: "kw", v: W }); else t.push({ k: "id", v: w });
        i += w.length; continue; }
      const dos = src.slice(i, i + 2);
      if (["<>", "!=", "<=", ">=", "||"].includes(dos)) { t.push({ k: "op", v: dos }); i += 2; continue; }
      if ("+-*/%^=<>(),[]".includes(c)) { t.push({ k: "op", v: c }); i++; continue; }
      throw new Error("carácter inesperado: " + c + " en " + src.slice(i, i + 30));
    }
    return t;
  }
  function parse(src) {
    const t = lexer(src); let p = 0;
    const ver = () => t[p], es = (k, v) => t[p] && t[p].k === k && (v === undefined || t[p].v === v);
    const toma = (k, v) => { if (!es(k, v)) throw new Error(`se esperaba ${v || k} y vino ${JSON.stringify(t[p])} en: ${src.slice(0, 80)}`); return t[p++]; };
    const PREC = { OR: 1, AND: 2, "=": 4, "<>": 4, "!=": 4, "<": 4, ">": 4, "<=": 4, ">=": 4, IN: 4, IS: 4, LIKE: 4, ILIKE: 4, "||": 5, "+": 6, "-": 6, "*": 7, "/": 7, "%": 7, "^": 8 };
    function binop() { const x = ver(); if (!x) return null; if (x.k === "kw" && ["OR", "AND", "IN", "IS", "LIKE", "ILIKE"].includes(x.v)) return x.v; if (x.k === "kw" && x.v === "NOT" && t[p + 1] && t[p + 1].k === "kw" && t[p + 1].v === "IN") return "NOT IN"; if (x.k === "op" && PREC[x.v]) return x.v; return null; }
    function expr(min = 0) {
      let izq = unario();
      for (;;) {
        const o = binop(); if (!o) break; const pr = PREC[o === "NOT IN" ? "IN" : o]; if (pr < min) break;
        p += o === "NOT IN" ? 2 : 1;
        if (o === "IN" || o === "NOT IN") { toma("op", "("); const l = []; if (!es("op", ")")) { l.push(expr()); while (es("op", ",")) { p++; l.push(expr()); } } toma("op", ")"); izq = { t: "in", x: izq, l, no: o === "NOT IN" }; continue; }
        if (o === "IS") { let no = false; if (es("kw", "NOT")) { p++; no = true; } toma("kw", "NULL"); izq = { t: "isnull", x: izq, no }; continue; }
        const der = expr(o === "^" ? pr : pr + 1); izq = { t: "bin", o, a: izq, b: der };
      }
      return izq;
    }
    function unario() {
      if (es("op", "-")) { p++; return { t: "neg", x: unario() }; }
      if (es("op", "+")) { p++; return unario(); }
      if (es("kw", "NOT")) { p++; return { t: "not", x: expr(3) }; }
      return postfijo(primario());
    }
    function postfijo(n) { while (es("op", "[")) { p++; const i = expr(); toma("op", "]"); n = { t: "idx", x: n, i }; } return n; }
    function primario() {
      const x = ver(); if (!x) throw new Error("expresión incompleta: " + src.slice(0, 80));
      if (x.k === "num") { p++; return { t: "lit", v: x.v }; }
      if (x.k === "str") { p++; return { t: "lit", v: x.v }; }
      if (x.k === "campo") { p++; return { t: "campo", v: x.v }; }
      if (x.k === "var") { p++; return { t: "var", v: x.v }; }
      if (x.k === "dolar") { p++; return { t: "dolar", v: x.v }; }
      if (x.k === "kw" && x.v === "NULL") { p++; return { t: "lit", v: null }; }
      if (x.k === "kw" && (x.v === "TRUE" || x.v === "FALSE")) { p++; return { t: "lit", v: x.v === "TRUE" }; }
      if (x.k === "kw" && x.v === "CASE") { p++; let base = null; if (!es("kw", "WHEN")) base = expr(); const ramas = []; let otro = null;
        while (es("kw", "WHEN")) { p++; const c = expr(); toma("kw", "THEN"); ramas.push([c, expr()]); }
        if (es("kw", "ELSE")) { p++; otro = expr(); } toma("kw", "END"); return { t: "case", base, ramas, otro }; }
      if (x.k === "op" && x.v === "(") { p++; const e = expr(); toma("op", ")"); return e; }
      if (x.k === "id") { p++; if (es("op", "(")) { p++; const args = []; if (!es("op", ")")) { args.push(expr()); while (es("op", ",")) { p++; args.push(expr()); } } toma("op", ")"); return { t: "fn", f: x.v.toLowerCase(), args }; }
        return { t: "campo", v: x.v }; }
      throw new Error("no entiendo " + JSON.stringify(x) + " en: " + src.slice(0, 80));
    }
    const r = expr(); if (p < t.length) throw new Error("sobra texto en: " + src.slice(0, 80)); return r;
  }
  const CACHE = new Map();
  const compilar = (s) => { if (!CACHE.has(s)) CACHE.set(s, parse(s)); return CACHE.get(s); };

  // ---------------------------------------------------------------------------------------- 2. GEOMETRÍA
  // Geometrías: {t:"P", c:[x,y]} | {t:"L", c:[[x,y]…]} | {t:"A", c:[[[x,y]…]…]} | {t:"G", g:[…]}  (A = polígono)
  const P = (x, y) => ({ t: "P", c: [x, y] });
  function deGeoJSON(g) { if (!g) return null;
    switch (g.type) { case "Point": return P(g.coordinates[0], g.coordinates[1]); case "LineString": return { t: "L", c: g.coordinates.map((q) => q.slice(0, 2)) };
      case "Polygon": return { t: "A", c: g.coordinates.map((r) => r.map((q) => q.slice(0, 2))) };
      case "MultiPoint": return { t: "G", g: g.coordinates.map((q) => P(q[0], q[1])) }; case "MultiLineString": return { t: "G", g: g.coordinates.map((l) => ({ t: "L", c: l.map((q) => q.slice(0, 2)) })) };
      case "MultiPolygon": return { t: "G", g: g.coordinates.map((a) => ({ t: "A", c: a.map((r) => r.map((q) => q.slice(0, 2))) })) }; default: return null; } }
  const partes = (g) => !g ? [] : g.t === "G" ? g.g.flatMap(partes) : [g];
  const largo = (c) => { let s = 0; for (let i = 1; i < c.length; i++) s += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); return s; };
  function enLinea(g, d) {   // punto y azimut (° desde el norte, como QGIS) a la distancia d
    const l = partes(g).find((x) => x.t === "L"); if (!l) return null; const c = l.c; let acum = 0;
    d = Math.max(0, d);
    for (let i = 1; i < c.length; i++) { const s = Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
      if (acum + s >= d || i === c.length - 1) { const f = s ? Math.min(1, (d - acum) / s) : 0; const x = c[i - 1][0] + f * (c[i][0] - c[i - 1][0]), y = c[i - 1][1] + f * (c[i][1] - c[i - 1][1]);
        const az = (Math.atan2(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]) * 180 / Math.PI + 360) % 360; return { x, y, az }; }
      acum += s; }
    return null; }
  function centroide(g) { const ps = partes(g); let sx = 0, sy = 0, n = 0;
    for (const q of ps) { if (q.t === "P") { sx += q.c[0]; sy += q.c[1]; n++; } else if (q.t === "L") { const m = enLinea(q, largo(q.c) / 2); if (m) { sx += m.x; sy += m.y; n++; } }
      else { const r = q.c[0]; let A = 0, cx = 0, cy = 0; for (let i = 0; i < r.length - 1; i++) { const k = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; A += k; cx += (r[i][0] + r[i + 1][0]) * k; cy += (r[i][1] + r[i + 1][1]) * k; }
        if (A) { sx += cx / (3 * A); sy += cy / (3 * A); n++; } } }
    return n ? P(sx / n, sy / n) : null; }
  function buffer(g, d, seg = 8) {   // QGIS buffer: puntos -> círculo; líneas -> franja con extremos redondos
    const out = []; const N = Math.max(4, seg * 4);
    for (const q of partes(g)) {
      if (q.t === "P") { const r = []; for (let i = 0; i <= N; i++) { const a = 2 * Math.PI * i / N; r.push([q.c[0] + d * Math.cos(a), q.c[1] + d * Math.sin(a)]); } out.push({ t: "A", c: [r] }); }
      else if (q.t === "L") { for (let i = 1; i < q.c.length; i++) { const [x1, y1] = q.c[i - 1], [x2, y2] = q.c[i], L = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / L * d, ny = (x2 - x1) / L * d;
          out.push({ t: "A", c: [[[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny], [x1 + nx, y1 + ny]]] }); }
        q.c.forEach((v) => out.push(buffer(P(v[0], v[1]), d, seg))); }
      else if (q.t === "A") out.push(q); }
    return out.length === 1 ? out[0] : { t: "G", g: out.flatMap(partes) }; }
  // transformaciones: solo las que usan las reglas (capa 3857 <-> 4326)
  const R = 6378137;
  function transformar(g, de, a) { const f = (x, y) => {
      if (/3857/.test(de) && /4326/.test(a)) return [x / R * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI];
      if (/4326/.test(de) && /3857/.test(a)) return [x * Math.PI / 180 * R, Math.log(Math.tan(Math.PI / 4 + y * Math.PI / 360)) * R];
      return [x, y]; };
    const m = (q) => q.t === "P" ? P(...f(...q.c)) : q.t === "L" ? { t: "L", c: q.c.map((v) => f(...v)) } : q.t === "A" ? { t: "A", c: q.c.map((r) => r.map((v) => f(...v))) } : { t: "G", g: q.g.map(m) };
    return g && m(g); }

  // ------------------------------------------------------------------------------------------ 3. EVALUAR
  const nulo = (v) => v === null || v === undefined;
  const num = (v) => nulo(v) ? null : typeof v === "number" ? v : typeof v === "boolean" ? +v : parseFloat(v);
  const verdad = (v) => !nulo(v) && v !== false && v !== 0 && v !== "";
  function evaluar(n, ctx) {
    switch (n.t) {
      case "lit": return n.v;
      case "campo": return ctx.campo(n.v);
      case "var": return ctx.vars[n.v];
      case "dolar": if (n.v === "geometry") return ctx.geom; throw new Error("$" + n.v + " no implementado");
      case "neg": { const v = num(evaluar(n.x, ctx)); return nulo(v) ? null : -v; }
      case "not": { const v = evaluar(n.x, ctx); return nulo(v) ? null : !verdad(v); }
      case "isnull": { const v = nulo(evaluar(n.x, ctx)); return n.no ? !v : v; }
      case "in": { const v = evaluar(n.x, ctx); if (nulo(v)) return null; const ok = n.l.some((e) => String(evaluar(e, ctx)) === String(v)); return n.no ? !ok : ok; }
      case "idx": { const a = evaluar(n.x, ctx), i = num(evaluar(n.i, ctx)); if (Array.isArray(a)) return a[i < 0 ? a.length + i : i] ?? null; if (a && typeof a === "object") return a[evaluar(n.i, ctx)] ?? null; return null; }
      case "case": { const b = n.base ? evaluar(n.base, ctx) : undefined;
        for (const [c, v] of n.ramas) { const r = evaluar(c, ctx); if (n.base ? String(r) === String(b) : verdad(r)) return evaluar(v, ctx); }
        return n.otro ? evaluar(n.otro, ctx) : null; }
      case "bin": { const o = n.o;
        if (o === "AND") { const a = evaluar(n.a, ctx); if (!nulo(a) && !verdad(a)) return false; const b = evaluar(n.b, ctx); if (!nulo(b) && !verdad(b)) return false; return nulo(a) || nulo(b) ? null : true; }
        if (o === "OR") { const a = evaluar(n.a, ctx); if (verdad(a)) return true; const b = evaluar(n.b, ctx); if (verdad(b)) return true; return nulo(a) || nulo(b) ? null : false; }
        const a = evaluar(n.a, ctx), b = evaluar(n.b, ctx);
        if (o === "||") return nulo(a) || nulo(b) ? null : String(a) + String(b);
        if (nulo(a) || nulo(b)) return null;
        if (["=", "<>", "!=", "<", ">", "<=", ">="].includes(o)) { const ambosNum = !isNaN(num(a)) && !isNaN(num(b)) && typeof a !== "string" && typeof b !== "string";
          const x = ambosNum ? num(a) : (typeof a === "number" || typeof b === "number") && !isNaN(num(a)) && !isNaN(num(b)) ? num(a) : String(a), y = ambosNum ? num(b) : typeof x === "number" ? num(b) : String(b);
          return o === "=" ? x === y : o === "<>" || o === "!=" ? x !== y : o === "<" ? x < y : o === ">" ? x > y : o === "<=" ? x <= y : x >= y; }
        const x = num(a), y = num(b);
        if (o === "+") return typeof a === "string" && typeof b === "string" && isNaN(x) ? a + b : x + y;
        if (o === "-") return x - y; if (o === "*") return x * y; if (o === "/") return y === 0 ? null : x / y; if (o === "%") return x % y; if (o === "^") return Math.pow(x, y);
        throw new Error("operador " + o); }
      case "fn": return llamar(n, ctx);
    }
    throw new Error("nodo " + n.t);
  }
  function llamar(n, ctx) {
    const f = n.f, A = n.args, v = (i) => evaluar(A[i], ctx);
    switch (f) {   // perezosas
      case "coalesce": for (const a of A) { const r = evaluar(a, ctx); if (!nulo(r)) return r; } return null;
      case "with_variable": { const nom = v(0), val = v(1); const vars = Object.assign({}, ctx.vars, { [nom]: val }); return evaluar(A[2], Object.assign({}, ctx, { vars })); }
      case "array_filter": { const arr = v(0) || []; return arr.filter((el) => verdad(evaluar(A[1], Object.assign({}, ctx, { vars: Object.assign({}, ctx.vars, { element: el }) })))); }
      case "array_foreach": { const arr = v(0) || []; return arr.map((el) => evaluar(A[1], Object.assign({}, ctx, { vars: Object.assign({}, ctx.vars, { element: el }) }))); }
      case "if": return verdad(v(0)) ? v(1) : (A[2] ? v(2) : null);
    }
    const a = A.map((x) => evaluar(x, ctx));
    switch (f) {
      case "abs": return nulo(a[0]) ? null : Math.abs(num(a[0]));
      case "cos": return Math.cos(num(a[0])); case "sin": return Math.sin(num(a[0])); case "tan": return Math.tan(num(a[0]));
      case "radians": return num(a[0]) * Math.PI / 180; case "degrees": return num(a[0]) * 180 / Math.PI;
      case "floor": return Math.floor(num(a[0])); case "ceil": return Math.ceil(num(a[0]));
      case "round": { const d = a.length > 1 ? num(a[1]) : 0, k = Math.pow(10, d); return Math.round(num(a[0]) * k) / k; }
      case "max": { const l = a.filter((x) => !nulo(x)).map(num); return l.length ? Math.max(...l) : null; }
      case "min": { const l = a.filter((x) => !nulo(x)).map(num); return l.length ? Math.min(...l) : null; }
      case "to_string": return nulo(a[0]) ? null : String(a[0]);
      case "trim": return nulo(a[0]) ? null : String(a[0]).trim();
      case "upper": return nulo(a[0]) ? null : String(a[0]).toUpperCase();
      case "string_to_array": return nulo(a[0]) ? [] : String(a[0]).split(a.length > 1 ? a[1] : ",");
      case "array": return a;
      case "array_get": { const arr = a[0] || []; const i = num(a[1]); return arr[i < 0 ? arr.length + i : i] ?? null; }
      case "array_length": return (a[0] || []).length;
      case "array_max": { const l = (a[0] || []).filter((x) => !nulo(x)).map(num); return l.length ? Math.max(...l) : null; }
      case "array_min": { const l = (a[0] || []).filter((x) => !nulo(x)).map(num); return l.length ? Math.min(...l) : null; }
      case "regexp_substr": { if (nulo(a[0])) return null; let m = null; try { m = new RegExp(String(a[1])).exec(String(a[0])); } catch (e) { return null; } return m ? (m.length > 1 && m[1] !== undefined ? m[1] : m[0]) : ""; }
      case "file_exists": return existeArchivo(a[0]);
      case "start_point": { const l = partes(a[0])[0]; return !l ? null : l.t === "P" ? l : l.t === "L" ? P(...l.c[0]) : P(...l.c[0][0]); }
      case "end_point": { const ps = partes(a[0]), l = ps[ps.length - 1]; return !l ? null : l.t === "P" ? l : l.t === "L" ? P(...l.c[l.c.length - 1]) : P(...l.c[0][l.c[0].length - 1]); }
      case "azimuth": { const p1 = a[0], p2 = a[1]; if (!p1 || !p2 || p1.t !== "P" || p2.t !== "P") return null; const r = Math.atan2(p2.c[0] - p1.c[0], p2.c[1] - p1.c[1]); return r < 0 ? r + 2 * Math.PI : r; }
      case "make_polygon": { const l = a[0]; if (!l || l.t !== "L" || l.c.length < 3) return null; const r = l.c.slice(); const f = r[0], u = r[r.length - 1]; if (f[0] !== u[0] || f[1] !== u[1]) r.push(f.slice()); return { t: "A", c: [r] }; }
      case "line_substring": { const l = partes(a[0]).find((q) => q.t === "L"); if (!l) return null; const L = largo(l.c), s = Math.max(0, num(a[1])), e = Math.min(L, num(a[2])); if (e <= s) return null;
        const out = [], ini = enLinea(l, s); out.push([ini.x, ini.y]); let acum = 0;
        for (let i = 1; i < l.c.length; i++) { acum += Math.hypot(l.c[i][0] - l.c[i - 1][0], l.c[i][1] - l.c[i - 1][1]); if (acum > s && acum < e) out.push(l.c[i].slice()); }
        const fin = enLinea(l, e); out.push([fin.x, fin.y]); return { t: "L", c: out }; }
      case "generate_series": { const s = num(a[0]), e = num(a[1]), st = a.length > 2 ? num(a[2]) : 1, out = []; if (st > 0) for (let x = s; x <= e + 1e-9; x += st) out.push(x); else if (st < 0) for (let x = s; x >= e - 1e-9; x += st) out.push(x); return out; }
      case "map": { const m = {}; for (let i = 0; i + 1 < a.length; i += 2) m[a[i]] = a[i + 1]; return m; }
      case "map_get": return a[0] && !nulo(a[1]) && Object.prototype.hasOwnProperty.call(a[0], a[1]) ? a[0][a[1]] : null;
      case "length": { if (a[0] && a[0].t) return partes(a[0]).reduce((s, q) => s + (q.t === "L" ? largo(q.c) : 0), 0); return nulo(a[0]) ? null : String(a[0]).length; }
      case "x": { const g = a[0]; return g && g.t === "P" ? g.c[0] : null; }
      case "y": { const g = a[0]; return g && g.t === "P" ? g.c[1] : null; }
      case "centroid": return centroide(a[0]);
      case "make_point": return P(num(a[0]), num(a[1]));
      case "make_line": { const pts = (a.length === 1 && Array.isArray(a[0]) ? a[0] : a).filter((q) => q && q.t === "P").map((q) => q.c); return pts.length > 1 ? { t: "L", c: pts } : null; }
      case "project": { const g = a[0]; if (!g || g.t !== "P") return null; const d = num(a[1]), az = num(a[2]), inc = a.length > 3 ? num(a[3]) : Math.PI / 2;
        return P(g.c[0] + d * Math.sin(inc) * Math.sin(az), g.c[1] + d * Math.sin(inc) * Math.cos(az)); }
      case "line_interpolate_point": { const r = enLinea(a[0], num(a[1])); return r ? P(r.x, r.y) : null; }
      case "line_interpolate_angle": { const r = enLinea(a[0], num(a[1])); return r ? r.az : null; }
      case "buffer": return a[0] ? buffer(a[0], num(a[1]), a.length > 2 ? num(a[2]) : 8) : null;
      case "collect_geometries": { const l = (a.length === 1 && Array.isArray(a[0]) ? a[0] : a).filter((q) => q && q.t); return l.length ? { t: "G", g: l.flatMap(partes) } : null; }
      case "transform": return transformar(a[0], String(a[1]), String(a[2]));
    }
    throw new Error("función no implementada: " + f);
  }

  // --------------------------------------------------------------------------------------- 4. SÍMBOLOS
  const PROP = { PropertySize: "size", PropertyAngle: "angle", PropertyName: "name", PropertyFillColor: "fill", PropertyStrokeColor: "stroke", PropertyStrokeWidth: "strokeWidth",
    PropertyLayerEnabled: "enabled", PropertyWidth: "width", PropertyHeight: "height", PropertyCustomDash: "dash", PropertyInterval: "interval", PropertyOffset: "offset",
    PropertyOffsetAlongLine: "offsetAlong", PropertyDashPatternOffset: "dashOffset", PropertyCharacter: "chr" };
  // Placas que las reglas leen por RUTA del PC (".../SIMBOLOGIA/svg_qgis/<código>.svg"): se sirven copiadas junto a la
  // página (simbologia/svg_qgis, simbologia/svg) y se buscan por carpeta + nombre (MotorQGIS.configurar).
  const ARCH = { base: "", lista: {} };
  function rutaLocal(ruta) { if (nulo(ruta)) return null; const m = /[\\/](svg_qgis|svg)[\\/]([^\\/]+)$/i.exec(String(ruta)); return m ? { sub: m[1].toLowerCase(), nom: m[2] } : null; }
  function existeArchivo(ruta) { const r = rutaLocal(ruta); return !!(r && ARCH.lista[r.sub] && ARCH.lista[r.sub].has(r.nom)); }
  function color(s) { if (nulo(s) || s === "") return null; if (typeof s !== "string") return null; if (s.startsWith("#")) return s; const p = s.split(",").map((x) => parseFloat(x)); if (p.length < 3 || p.some(isNaN)) return null; return `rgba(${p[0]},${p[1]},${p[2]},${(p.length > 3 ? p[3] : 255) / 255})`; }
  function aPx(valor, unidad, vista) {   // tamaños a píxeles, como QgsRenderContext
    const v = num(valor) || 0;
    switch (unidad) {
      case "RenderMetersInMapUnits": case "MetersInMapUnits": return v * vista.kMetros / vista.mapPorPx;   // metros de terreno -> unidades del mapa (3857) -> px
      case "MapUnit": case "RenderMapUnits": return v / vista.mapPorPx;
      case "Point": return v * vista.dpi / 72;
      case "Pixel": return v;
      case "MM": default: return v * vista.dpi / 25.4;
    }
  }
  function prop(capa, nombre, ctx, base) { const e = capa.ddMap[nombre]; if (!e) return base; try { const r = evaluar(compilar(e), ctx); return nulo(r) ? base : r; } catch (err) { ctx.errores.push(err.message); return base; } }
  function preparar(sym) {   // índice de propiedades definidas por datos de cada capa (una vez)
    for (const c of sym.capas) { c.ddMap = {}; for (const [k, e] of Object.entries(c.dd || {})) if (PROP[k]) c.ddMap[PROP[k]] = e; if (c.sub) preparar(c.sub); }
    return sym; }
  const SVGS = new Map();
  function imgSvg(b64, relleno, borde) {
    const k = b64 + "|" + relleno + "|" + borde; if (SVGS.has(k)) return SVGS.get(k);
    let txt = atob(b64.replace(/^base64:/, ""));
    try { txt = decodeURIComponent(escape(txt)); } catch (e) { /* ascii */ }
    txt = txt.replace(/param\(fill\)[^"']*/g, relleno || "#000").replace(/param\(outline\)[^"']*/g, borde || "#000").replace(/param\(outline-width\)[^"']*/g, "1").replace(/param\([^)]*\)[^"']*/g, "1");
    const im = new Image(); const pr = new Promise((ok) => { im.onload = () => ok(im); im.onerror = () => ok(null); });
    im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(txt);
    const o = { im, pr }; SVGS.set(k, o); return o; }

  function imgSvgRuta(ruta, relleno, borde) {
    const r = rutaLocal(ruta); if (!r || !existeArchivo(ruta)) return null;
    const k = "R|" + r.sub + "/" + r.nom + "|" + relleno + "|" + borde; if (SVGS.has(k)) return SVGS.get(k);
    const im = new Image(); const pr = fetch(`${ARCH.base}/${r.sub}/${encodeURIComponent(r.nom)}`).then((x) => x.text()).then((txt) => new Promise((ok) => {
      txt = txt.replace(/param\(fill\)[^"']*/g, relleno || "#000").replace(/param\(outline\)[^"']*/g, borde || "#000").replace(/param\(outline-width\)[^"']*/g, "1").replace(/param\([^)]*\)[^"']*/g, "1");
      im.onload = () => ok(im); im.onerror = () => ok(null); im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(txt); })).catch(() => null);
    const o = { im, pr }; SVGS.set(k, o); return o; }

  function dibujarGeom(g, sym, ctx, vista, cv) {
    for (const capa of sym.capas) {
      if (!capa.on) continue;
      if (!verdad(prop(capa, "enabled", ctx, true))) continue;
      const pr = capa.props || {};
      switch (capa.tipo) {
        case "GeometryGenerator": {
          let ng = null; try { ng = evaluar(compilar(pr.geometryModifier), Object.assign({}, ctx, { geom: g })); } catch (e) { ctx.errores.push(e.message); }
          if (ng && capa.sub) dibujarGeom(ng, capa.sub, Object.assign({}, ctx, { geom: g }), vista, cv);
          break; }
        case "SimpleLine": for (const q of partes(g)) { const anillos = q.t === "L" ? [q.c] : q.t === "A" ? q.c : []; if (!anillos.length) continue;
            const col = color(prop(capa, "stroke", ctx, pr.line_color)); if (!col || pr.line_style === "no") continue;
            cv.save(); cv.strokeStyle = col; cv.lineWidth = Math.max(aPx(prop(capa, "strokeWidth", ctx, pr.line_width), pr.line_width_unit, vista), 0.5);
            cv.lineCap = pr.capstyle === "flat" ? "butt" : pr.capstyle === "round" ? "round" : "square"; cv.lineJoin = pr.joinstyle === "round" ? "round" : pr.joinstyle === "miter" ? "miter" : "bevel";
            const dash = String(prop(capa, "dash", ctx, pr.customdash) || "");
            if (pr.use_custom_dash === "1" || capa.ddMap.dash) cv.setLineDash(dash.split(";").map((x) => aPx(x, pr.customdash_unit, vista)));
            else if (pr.line_style === "dash") cv.setLineDash([4 * cv.lineWidth, 2 * cv.lineWidth]); else if (pr.line_style === "dot") cv.setLineDash([cv.lineWidth, 2 * cv.lineWidth]);
            cv.lineDashOffset = aPx(prop(capa, "dashOffset", ctx, pr.dash_pattern_offset || 0), pr.dash_pattern_offset_unit, vista);
            const off = aPx(prop(capa, "offset", ctx, pr.offset || 0), pr.offset_unit, vista);
            for (const r of anillos) { cv.beginPath(); r.forEach((v, i) => { let [x, y] = vista.px(v[0], v[1]);
                if (off && r.length > 1) { const j = Math.min(i, r.length - 2), [x1, y1] = vista.px(...r[j]), [x2, y2] = vista.px(...r[j + 1]), L = Math.hypot(x2 - x1, y2 - y1) || 1; x += -(y2 - y1) / L * -off; y += (x2 - x1) / L * -off; }
                i ? cv.lineTo(x, y) : cv.moveTo(x, y); }); cv.stroke(); }
            cv.restore(); }
          break;
        case "SimpleFill": for (const q of partes(g)) { if (q.t !== "A") continue;
            const rel = color(prop(capa, "fill", ctx, pr.color)), bor = color(prop(capa, "stroke", ctx, pr.outline_color));
            cv.save(); cv.beginPath(); q.c.forEach((r) => r.forEach((v, i) => { const [x, y] = vista.px(v[0], v[1]); i ? cv.lineTo(x, y) : cv.moveTo(x, y); }));
            if (rel && pr.style !== "no") { cv.fillStyle = rel; cv.fill("evenodd"); }
            if (bor && pr.outline_style !== "no") { cv.strokeStyle = bor; cv.lineWidth = Math.max(aPx(prop(capa, "strokeWidth", ctx, pr.outline_width), pr.outline_width_unit, vista), 0.3); cv.stroke(); }
            cv.restore(); }
          break;
        case "SimpleMarker": case "SvgMarker": case "EllipseMarker": case "FontMarker":
          for (const q of partes(g)) { const pt = q.t === "P" ? q : centroide(q); if (!pt) continue; marcador(capa, pt, ctx, vista, cv, 0); }
          break;
        case "MarkerLine": for (const q of partes(g)) { if (q.t !== "L") continue;
            const intv = aPx(prop(capa, "interval", ctx, pr.interval), pr.interval_unit, vista) * vista.mapPorPx, L = largo(q.c), off0 = aPx(prop(capa, "offsetAlong", ctx, pr.offset_along_line || 0), pr.offset_along_line_unit, vista) * vista.mapPorPx;
            const sitios = pr.placements || pr.placement || "interval", lst = [];
            if (/FirstVertex/i.test(sitios) || sitios === "firstvertex") lst.push(0); if (/LastVertex/i.test(sitios) || sitios === "lastvertex") lst.push(L);
            if (/Interval/i.test(sitios) || sitios === "interval") for (let d = off0; d <= L + 1e-9 && intv > 0; d += intv) lst.push(d);
            if (/CentralPoint/i.test(sitios) || sitios === "centralpoint") lst.push(L / 2);
            for (const d of lst) { const r = enLinea(q, d); if (!r) continue; for (const sc of (capa.sub ? capa.sub.capas : [])) marcador(sc, P(r.x, r.y), ctx, vista, cv, pr.rotate === "1" ? r.az - 90 : 0); } }
          break;
      }
    }
  }
  function marcador(capa, pt, ctx, vista, cv, giroLinea) {
    if (!capa.on || !verdad(prop(capa, "enabled", ctx, true))) return;
    const pr = capa.props || {}, [x, y] = vista.px(pt.c[0], pt.c[1]);
    const ang = (num(prop(capa, "angle", ctx, pr.angle || 0)) || 0) + giroLinea;
    let [ox, oy] = String(pr.offset || "0,0").split(",").map((s) => aPx(s, pr.offset_unit, vista));
    cv.save(); cv.translate(x, y); cv.rotate(ang * Math.PI / 180); cv.translate(ox || 0, oy || 0);
    if (capa.tipo === "SvgMarker") {
      const w = aPx(prop(capa, "width", ctx, prop(capa, "size", ctx, pr.size)), pr.size_unit, vista);
      const fijo = pr.fixedAspectRatio && pr.fixedAspectRatio !== "0" ? parseFloat(pr.fixedAspectRatio) : 0;
      const rel = color(prop(capa, "fill", ctx, pr.color)), bor = color(pr.outline_color);
      const o = capa.ddMap.name ? imgSvgRuta(prop(capa, "name", ctx, null), rel, bor) || (capa.svg_b64 ? imgSvg(capa.svg_b64, rel, bor) : null) : capa.svg_b64 ? imgSvg(capa.svg_b64, rel, bor) : null;
      if (o && o.im.complete && o.im.naturalWidth) { const h = capa.ddMap.height ? aPx(prop(capa, "height", ctx, w), pr.size_unit, vista) : fijo ? w * fijo : w * o.im.naturalHeight / o.im.naturalWidth;
        if (w > 0.2) cv.drawImage(o.im, -w / 2, -h / 2, w, h); }
      else if (o) ctx.pendientes.push(o.pr);
    } else if (capa.tipo === "FontMarker") {   // un carácter (p. ej. la velocidad) en la fuente del símbolo
      const s = aPx(prop(capa, "size", ctx, pr.size), pr.size_unit, vista), chr = prop(capa, "chr", ctx, pr.chr);
      if (s > 0.3 && !nulo(chr) && String(chr) !== "") {
        cv.font = `${/bold/i.test(pr.font_style || "") ? "700" : "400"} ${s}px ${pr.font || "Arial"}, Arial, sans-serif`; cv.textAlign = "center"; cv.textBaseline = "middle";
        const bw = aPx(pr.outline_width, pr.outline_width_unit, vista), bor = color(pr.outline_color);
        if (bw > 0 && bor) { cv.lineWidth = bw * 2; cv.strokeStyle = bor; cv.strokeText(String(chr), 0, 0); }
        cv.fillStyle = color(prop(capa, "fill", ctx, pr.color)) || "#000"; cv.fillText(String(chr), 0, 0); }
    } else if (capa.tipo === "EllipseMarker") {
      const w = aPx(pr.symbol_width, pr.symbol_width_unit, vista), h = aPx(pr.symbol_height, pr.symbol_height_unit, vista);
      cv.beginPath(); cv.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI);
      const rel = color(prop(capa, "fill", ctx, pr.fill_color || pr.color)); if (rel) { cv.fillStyle = rel; cv.fill(); }
      const bor = color(prop(capa, "stroke", ctx, pr.outline_color)); if (bor && pr.outline_style !== "no") { cv.strokeStyle = bor; cv.lineWidth = Math.max(aPx(pr.outline_width, pr.outline_width_unit, vista), .3); cv.stroke(); }
    } else {
      const s = aPx(prop(capa, "size", ctx, pr.size), pr.size_unit, vista); if (s <= 0.05) { cv.restore(); return; }
      const nombre = String(prop(capa, "name", ctx, pr.name || "circle")); cv.beginPath();
      if (nombre === "square") cv.rect(-s / 2, -s / 2, s, s);
      else if (nombre === "triangle" || nombre === "equilateral_triangle") { cv.moveTo(0, -s / 2); cv.lineTo(s / 2, s / 2); cv.lineTo(-s / 2, s / 2); cv.closePath(); }
      else if (nombre === "diamond") { cv.moveTo(0, -s / 2); cv.lineTo(s / 2, 0); cv.lineTo(0, s / 2); cv.lineTo(-s / 2, 0); cv.closePath(); }
      else cv.arc(0, 0, s / 2, 0, 2 * Math.PI);
      const rel = color(prop(capa, "fill", ctx, pr.color)); if (rel) { cv.fillStyle = rel; cv.fill(); }
      const bor = color(prop(capa, "stroke", ctx, pr.outline_color)); if (bor && pr.outline_style !== "no") { cv.strokeStyle = bor; cv.lineWidth = Math.max(aPx(pr.outline_width, pr.outline_width_unit, vista), .3); cv.stroke(); }
    }
    cv.restore();
  }

  // ------------------------------------------------------------------------------------------ 5. MAPA
  // capas: [{nombre, renderer:{atributo, simbolos:{valor: símbolo}}, features:[{a, g}]}] de abajo hacia arriba
  async function dibujarMapa(cv, ext, capas, opciones = {}) {
    const W = cv.canvas.width, H = cv.canvas.height, dpi = opciones.dpi || 96;
    const mapPorPx = (ext.xmax - ext.xmin) / W;
    const latC = (2 * Math.atan(Math.exp(((ext.ymin + ext.ymax) / 2) / R)) - Math.PI / 2);
    const vista = { dpi, mapPorPx, kMetros: 1 / Math.cos(latC), px: (x, y) => [(x - ext.xmin) / mapPorPx, (ext.ymax - y) / mapPorPx] };
    const escala = (ext.xmax - ext.xmin) / (W / dpi * 0.0254);   // como QgsScaleCalculator en un SRC proyectado
    const errores = [], pendientes = [];
    for (let pasada = 0; pasada < 2; pasada++) {
      cv.save(); if (opciones.fondo === "transparente") cv.clearRect(0, 0, W, H); else { cv.fillStyle = opciones.fondo || "#ffffff"; cv.fillRect(0, 0, W, H); } cv.restore();
      errores.length = 0; pendientes.length = 0;
      for (const c of capas) {
        const attr = c.renderer.atributo, sims = c.renderer.simbolos;
        Object.values(sims).forEach((s) => { if (!s.__listo) { preparar(s); s.__listo = true; } });
        for (const f of c.features) {
          const g = deGeoJSON(f.g); if (!g) continue;
          const campos = {}; Object.keys(f.a).forEach((k) => { campos[k.toLowerCase()] = f.a[k]; });
          const ctx = { geom: g, vars: Object.assign({ map_scale: escala, layer_crs: "EPSG:3857" }, opciones.variables || {}), errores, pendientes,
                        campo: (n) => { const k = n.toLowerCase(); return k in campos ? campos[k] : null; } };
          let clave; try { clave = attr ? evaluar(compilar(attr), ctx) : "*"; } catch (e) { errores.push(e.message); continue; }
          const sym = sims[nulo(clave) ? "" : String(clave)] || sims["*"]; if (!sym) continue;
          dibujarGeom(g, sym, ctx, vista, cv);
        }
      }
      if (!pendientes.length) break;
      await Promise.all(pendientes);   // las SVG se cargan la primera vez: se dibuja otra vez
    }
    return { escala, errores: [...new Set(errores)] };
  }
  // clave de la categoría de un elemento (para bajar solo los símbolos que se usan)
  function clave(atributo, atributos, geojson) { const campos = {}; Object.keys(atributos).forEach((k) => { campos[k.toLowerCase()] = atributos[k]; });
    const ctx = { geom: deGeoJSON(geojson), vars: { layer_crs: "EPSG:3857" }, errores: [], pendientes: [], campo: (n) => { const k = n.toLowerCase(); return k in campos ? campos[k] : null; } };
    try { const v = atributo ? evaluar(compilar(atributo), ctx) : "*"; return nulo(v) ? "" : String(v); } catch (e) { return null; } }
  function configurar(o) { ARCH.base = o.base || ""; ARCH.lista = {}; Object.entries(o.lista || {}).forEach(([k, l]) => { ARCH.lista[k] = new Set(l); }); }
  global.MotorQGIS = { parse, evaluar, dibujarMapa, clave, configurar };
})(window);
