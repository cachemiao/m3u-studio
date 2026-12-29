/* Pure group edits: callers validate the candidate before applying it as a draft. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else (root.M3UStudio ??= {}).groupCore = factory();
})(globalThis, function () {
  "use strict";
  function validName(name) {
    return typeof name === "string" && !!name.trim() && name.length <= 200 && !/[,"\x00-\x1f\x7f]/.test(name);
  }
  function edit(state, options, uid) {
    const { mode, listId, group, targetId } = options;
    const draft = JSON.parse(JSON.stringify(state));
    const source = draft.lists.find(l => l.id === listId);
    if (!source?.groups.includes(group)) throw Error("groupMissing");
    const channels = source.channels.filter(ch => ch.group === group);
    if (mode === "delete") {
      if (channels.length) throw Error("m7");
      source.groups = source.groups.filter(g => g !== group);
    } else if (mode === "rename" || mode === "duplicate") {
      const name = options.name?.trim();
      if (!validName(name)) throw Error("groupNameInvalid");
      if (source.groups.includes(name)) throw Error("m6");
      if (mode === "rename") {
        source.groups[source.groups.indexOf(group)] = name;
        channels.forEach(ch => { ch.group = name; });
      } else {
        source.groups.splice(source.groups.indexOf(group) + 1, 0, name);
        appendCopies(source, channels, name, uid);
      }
    } else if (mode === "copy" || mode === "move") {
      const target = draft.lists.find(l => l.id === targetId);
      if (!target || target === source) throw Error("m361");
      if (!target.groups.includes(group)) target.groups.push(group);
      appendCopies(target, channels, group, uid);
      if (mode === "move") {
        source.channels = source.channels.filter(ch => ch.group !== group);
        source.groups = source.groups.filter(g => g !== group);
      }
    } else throw Error("groupInvalidAction");
    return draft;
  }
  function appendCopies(target, channels, group, uid) {
    const used = new Set(target.channels.map(ch => ch.id));
    for (const original of channels) {
      let id = uid(), suffix = 1;
      const base = id;
      while (used.has(id)) id = base + "_" + suffix++;
      used.add(id);
      target.channels.push({ ...original, id, group });
    }
  }
  return { edit, validName };
});
