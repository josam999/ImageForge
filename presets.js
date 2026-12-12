/* ImageForge — filter recipes.
   A filter is a recipe, not a fixed look: named numbers the user can change,
   save and reuse. Built-in ones are only starting points. */
(function (G) {
  'use strict';

  // Every recipe uses the same adjustable numbers, so anything can be tweaked.
  const ZERO = {
    brightness: 100, contrast: 100, exposure: 0, saturation: 100,
    highlights: 0, shadows: 0, vibrance: 0, tint: 0,
    temperature: 0, hue: 0, blur: 0, sharpen: 0, vignette: 0
  };

  const P = (id, name, adj, tint) => ({ id, name, adj: Object.assign({}, ZERO, adj), tint: tint || null, builtin: true });

  const BUILTIN = [
    P('none', 'أصلي', {}),
    P('warm', 'دافئ', { temperature: 28, saturation: 108, brightness: 103 }, { color: '#ff8a3d', alpha: .06 }),
    P('cool', 'بارد', { temperature: -28, saturation: 104, contrast: 104 }, { color: '#4d7dff', alpha: .07 }),
    P('bw', 'أبيض وأسود', { saturation: 0, contrast: 112 }, null),
    P('bwsoft', 'أبيض وأسود ناعم', { saturation: 0, contrast: 96, brightness: 106 }, { color: '#f0e6d8', alpha: .10 }),
    P('cine', 'سينمائي', { contrast: 118, saturation: 88, temperature: -8, exposure: 4 }, { color: '#1b3b6f', alpha: .12 }),
    P('vivid', 'حيوي', { saturation: 142, contrast: 112, brightness: 102 }, null),
    P('fade', 'باهت', { contrast: 82, saturation: 78, brightness: 108 }, { color: '#d8c8b0', alpha: .12 }),
    P('night', 'ليلي', { brightness: 88, contrast: 122, saturation: 92, temperature: -18 }, { color: '#0d1b3a', alpha: .14 }),
    P('copper', 'نحاسي', { temperature: 34, saturation: 118, contrast: 108 }, { color: '#c0602a', alpha: .10 }),
    P('forest', 'طبيعي', { saturation: 116, temperature: -6, contrast: 105 }, { color: '#2f6b3a', alpha: .07 }),
    P('portrait', 'بورتريه ناعم', { brightness: 105, contrast: 96, saturation: 104, blur: 0.6 }, { color: '#ffd9c0', alpha: .08 }),
    P('sharp', 'حاد', { contrast: 110, sharpen: 45, saturation: 106 }, null),
    P('dream', 'حلم', { brightness: 108, contrast: 92, saturation: 112, blur: 1.4 }, { color: '#ffd0e8', alpha: .10 }),
    P('neon', 'نيون', { saturation: 165, contrast: 118, hue: -12 }, { color: '#7c6cff', alpha: .10 }),
    P('old', 'قديم', { saturation: 62, contrast: 96, brightness: 104, temperature: 18 }, { color: '#a8792e', alpha: .16 }),
    P('mono2', 'رمادي دافئ', { saturation: 12, contrast: 108, brightness: 103 }, { color: '#b98a5a', alpha: .10 })
  ];

  const KEY = 'imgforge.filters.v1';

  /* The list the user is working with right now. It is the source of truth for the
     session even when the browser refuses to persist it (private mode, full quota),
     so a filter built on a full phone is never lost before the page is closed. */
  let mem = null;

  function loadCustom() {
    if (mem) return mem.slice();
    try {
      const raw = localStorage.getItem(KEY);
      const list = raw ? JSON.parse(raw) : [];
      mem = Array.isArray(list) ? list.filter(f => f && f.id && f.name && f.adj) : [];
    } catch (e) { mem = []; }
    return mem.slice();
  }

  /* returns true only when the list really reached storage, so the caller can stop
     telling the user it was saved when the browser quietly refused */
  function saveCustom(list) {
    mem = list.slice();
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
  }

  function all() { return BUILTIN.concat(loadCustom()); }

  function get(id) {
    const f = all().find(x => x.id === id);
    return f || BUILTIN[0];
  }

  function add(name, adj, tint) {
    const list = loadCustom();
    const id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const rec = { id, name: name || ('فلتر ' + (list.length + 1)), adj: Object.assign({}, ZERO, adj), tint: tint || null };
    list.push(rec); rec.saved = saveCustom(list);
    return rec;
  }

  function update(id, patch) {
    const list = loadCustom();
    const i = list.findIndex(x => x.id === id);
    if (i < 0) return null;
    list[i] = Object.assign({}, list[i], patch);
    if (patch.adj) list[i].adj = Object.assign({}, list[i].adj, patch.adj);
    list[i].saved = saveCustom(list);
    return list[i];
  }

  function remove(id) {
    const list = loadCustom().filter(x => x.id !== id);
    saveCustom(list);
  }

  G.Presets = { ZERO, BUILTIN, all, get, add, update, remove, loadCustom };
})(window);
