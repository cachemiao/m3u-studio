/* Sidebar group actions and their anchored, keyboard-accessible menu. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else (root.M3UStudio ??= {}).createGroups = factory;
})(globalThis, function (ctx) {
  "use strict";
  let anchor, transferContext, menuOffset;
  const menu = () => ctx.$("#groupOptionsMenu");
  function closeGroupMenu() {
    if (menu().matches(":popover-open")) menu().hidePopover();
    anchor?.setAttribute("aria-expanded", "false");
  }
  function capture(list, group) {
    return { listId: list.id, group, state: ctx.model.state,
      owner: ctx.model.workspaceOwner, revision: ctx.model.state.revision,
      fingerprint: ctx.core.fingerprint(ctx.model.state) };
  }
  function fresh(context) {
    return !ctx.$("#appShell").hidden && ctx.model.state === context.state &&
      ctx.model.workspaceOwner === context.owner && ctx.model.state.revision === context.revision &&
      ctx.model.selected === context.listId && ctx.core.fingerprint(ctx.model.state) === context.fingerprint;
  }
  async function apply(context, changes, alive = () => true) {
    if (!alive() || !fresh(context)) throw Error(ctx.t("m70"));
    const candidate = M3UStudio.groupCore.edit(ctx.model.state,
      { listId: context.listId, group: context.group, ...changes }, ctx.uid);
    const checked = await ctx.api("/api/validate", ctx.json("POST", candidate));
    if (!alive() || !fresh(context)) throw Error(ctx.t("m70"));
    ctx.model.state.lists = checked.lists;
    ctx.model.state.epg = checked.epg;
    if (ctx.model.group === context.group) {
      if (changes.mode === "rename") ctx.model.group = changes.name.trim();
      if (changes.mode === "delete" || changes.mode === "move") ctx.model.group = "";
    }
    const remaining = new Set(ctx.current().channels.map(ch => ch.id));
    ctx.model.selectedChannels = new Set([...ctx.model.selectedChannels].filter(id => remaining.has(id)));
    ctx.changed();
    ctx.toast(ctx.t("groupApplied"), true);
  }
  async function action(context, mode) {
    closeGroupMenu();
    try {
      if (mode === "export") {
        if (!fresh(context)) throw Error(ctx.t("m70"));
        await ctx.exportM3u({ list: ctx.current(), group: context.group });
        return;
      }
      if (mode === "transfer") {
        const targets = ctx.model.state.lists.filter(l => l.id !== context.listId);
        if (!targets.length) return ctx.toast(ctx.t("m361"));
        transferContext = context;
        const form = ctx.$("#groupTransferForm");
        form.reset();
        ctx.$("#groupTransferApply").disabled = false;
        ctx.$("#groupTransferTarget").replaceChildren(...targets.map(list => {
          const option = ctx.el("option", list.name); option.value = list.id; return option;
        }));
        const source = ctx.current();
        window.M3UI18n.setText(ctx.$("#groupTransferScope"), ctx.t("groupScope", {
          p0: context.group, p1: source.channels.filter(ch => ch.group === context.group).length }));
        syncTransfer();
        ctx.$("#groupTransferDialog").showModal();
        return;
      }
      const changes = { mode };
      if (mode === "rename" || mode === "duplicate") {
        const list = ctx.current();
        let value = context.group;
        if (mode === "duplicate") {
          const suffix = String(ctx.t("groupCopySuffix"));
          const base = context.group.slice(0, 180) + suffix;
          value = base;
          let i = 2;
          while (list.groups.includes(value)) value = base + " " + i++;
        }
        const name = await ctx.uiPrompt({ title: ctx.t(mode === "rename" ? "m5" : "groupDuplicate"),
          value, confirmLabel: ctx.t(mode === "rename" ? "uiSave" : "groupDuplicate"),
          validate: text => !M3UStudio.groupCore.validName(text.trim()) ? ctx.t("groupNameInvalid") :
            list.groups.includes(text.trim()) && !(mode === "rename" && text.trim() === context.group) ? ctx.t("m6") : null });
        if (!name || (mode === "rename" && name.trim() === context.group)) return;
        changes.name = name;
      } else if (mode === "delete") {
        if (ctx.current().channels.some(ch => ch.group === context.group)) return ctx.toast(ctx.t("m7"));
        if (!(await ctx.uiConfirm(ctx.t("m8") + context.group + "?"))) return;
      }
      await apply(context, changes);
    } catch (error) { ctx.toast(window.M3UI18n.error(ctx.t(error.message))); }
  }
  function syncTransfer() {
    const move = ctx.$("#groupTransferMode").value === "move";
    const hint = ctx.$("#groupTransferHint");
    window.M3UI18n.setText(hint, ctx.t(move ? "groupMoveHint" : "groupCopyHint"));
    hint.classList.toggle("error", move);
    window.M3UI18n.setText(ctx.$("#groupTransferApply"), ctx.t(move ? "m357" : "m358"));
  }
  function positionGroupMenu() {
    if (!menu().matches(":popover-open") || !anchor?.isConnected) return;
    const rect = anchor.getBoundingClientRect(), box = menu().getBoundingClientRect();
    const x = menuOffset ? rect.left + menuOffset.x : rect.right + 8;
    const y = menuOffset ? rect.top + menuOffset.y : rect.top;
    menu().style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + "px";
    menu().style.top = Math.max(8, Math.min(y, innerHeight - box.height - 8)) + "px";
  }
  function openGroupMenu(list, group, trigger, point) {
    closeGroupMenu();
    anchor = trigger;
    const rect = trigger.getBoundingClientRect();
    menuOffset = point ? { x: point.x - rect.left, y: point.y - rect.top } : null;
    const context = capture(list, group);
    menu().replaceChildren();
    for (const [mode, key, icon] of [["rename", "groupRename", "✎"], ["duplicate", "groupDuplicate", "⧉"],
      ["transfer", "groupTransfer", "↗"], ["export", "exportM3u", "↓"], ["delete", "groupDelete", "×"]]) {
      if (mode === "export" && ctx.isDemo) continue;
      const item = ctx.button(undefined, () => action(context, mode), "group-menu-item" + (mode === "delete" ? " danger" : ""));
      item.setAttribute("role", "menuitem"); item.dataset.action = mode;
      const glyph = ctx.el("span", icon, "group-menu-icon"); glyph.setAttribute("aria-hidden", "true");
      item.append(glyph, ctx.el("span", ctx.t(key)));
      menu().append(item);
    }
    menu().showPopover();
    positionGroupMenu();
    trigger.setAttribute("aria-expanded", "true");
    menu().querySelector("button").focus({ preventScroll: true });
  }
  function bindGroupMenu(row, list, group) {
    const button = row.querySelector("button");
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", "groupOptionsMenu");
    window.M3UI18n.setAttribute(button, "title", ctx.t("groupContextHint"));
    let timer, start, suppressClickUntil = 0;
    const cancelPress = () => { clearTimeout(timer); start = null; };
    row.addEventListener("contextmenu", event => {
      event.preventDefault();
      if (start || event.pointerType === "touch") suppressClickUntil = performance.now() + 1200;
      cancelPress();
      openGroupMenu(list, group, button, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null);
    });
    button.addEventListener("keydown", event => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault(); cancelPress(); openGroupMenu(list, group, button);
      }
    });
    button.addEventListener("pointerdown", event => {
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      cancelPress(); start = { x: event.clientX, y: event.clientY };
      const point = { ...start };
      timer = setTimeout(() => {
        if (!row.isConnected) return;
        suppressClickUntil = performance.now() + 1200;
        openGroupMenu(list, group, button, point);
      }, 550);
    });
    button.addEventListener("pointermove", event => {
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) cancelPress();
    });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
      button.addEventListener(name, cancelPress);
    row.addEventListener("click", event => {
      if (performance.now() < suppressClickUntil) {
        event.preventDefault(); event.stopImmediatePropagation(); suppressClickUntil = 0;
      }
    }, true);
  }
  return { openGroupMenu, closeGroupMenu, bindGroupMenu, install() {
    // Manual popover avoids native light-dismiss on touch release when a menu
    // opens midway through a long press. Dismiss on a new outside interaction.
    const dismissOutside = event => {
      if (menu().matches(":popover-open") && !menu().contains(event.target) && !anchor?.contains(event.target))
        closeGroupMenu();
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("click", dismissOutside);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && menu().matches(":popover-open")) {
        event.preventDefault(); closeGroupMenu(); anchor?.focus({ preventScroll: true });
      }
    });
    menu().addEventListener("toggle", event => {
      if (event.newState === "closed") anchor?.setAttribute("aria-expanded", "false");
    });
    menu().addEventListener("keydown", event => {
      const items = [...menu().querySelectorAll("button")], index = items.indexOf(document.activeElement);
      let next;
      if (event.key === "ArrowDown") next = (index + 1) % items.length;
      if (event.key === "ArrowUp") next = (index + items.length - 1) % items.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = items.length - 1;
      if (next !== undefined) { event.preventDefault(); items[next].focus(); }
      if (event.key === "Escape") { event.preventDefault(); closeGroupMenu(); anchor?.focus({ preventScroll: true }); }
    });
    addEventListener("resize", closeGroupMenu);
    document.addEventListener("scroll", event => { if (!menu().contains(event.target)) positionGroupMenu(); }, true);
    ctx.$("#groupTransferMode").onchange = syncTransfer;
    for (const id of ["groupTransferClose", "groupTransferCancel"])
      ctx.$("#" + id).onclick = () => ctx.$("#groupTransferDialog").close();
    ctx.$("#groupTransferDialog").addEventListener("close", () => { if (!ctx.$("#groupTransferDialog").open) transferContext = null; });
    ctx.$("#groupTransferForm").onsubmit = async event => {
      event.preventDefault();
      const context = transferContext, button = ctx.$("#groupTransferApply");
      const changes = { mode: ctx.$("#groupTransferMode").value, targetId: ctx.$("#groupTransferTarget").value };
      button.disabled = true;
      try {
        await apply(context, changes, () => transferContext === context && ctx.$("#groupTransferDialog").open &&
          ctx.$("#groupTransferMode").value === changes.mode && ctx.$("#groupTransferTarget").value === changes.targetId);
        if (transferContext === context) ctx.$("#groupTransferDialog").close();
      } catch (error) { ctx.toast(window.M3UI18n.error(ctx.t(error.message))); }
      finally { if (transferContext === context || !ctx.$("#groupTransferDialog").open) button.disabled = false; }
    };
  } };
});
