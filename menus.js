// Native top-layer popovers escape both the composer and scrolling preset tables.
const symbols = {
  orchestrator: "M12 3v6M4 20v-6h16v6M12 9v11M9 3h6v5H9z",
  planner: "M5 4h14v16H5zM8 9h8M8 13h5",
  builder: "M4 20 15 9M8 5l4-3 10 10-4 4z",
  quick: "M14 2 4 14h7l-1 8 10-13h-7z",
  explorer: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  librarian: "M3 4v16M7 4v16M11 5l5-1 4 15-5 1z",
  oracle: "M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  "plan-consultant": "M3 4h18v13H9l-6 4zM8 9h8",
  "plan-reviewer": "M5 3h14v18H5zM8 12l3 3 5-6",
  "test-engineer": "M8 3h8M10 3v7L4 20h16l-6-10V3M8 15h8",
  "code-reviewer": "M7 6 2 12l5 6M17 6l5 6-5 6M13 5l-2 14",
  "security-reviewer": "M12 2 3 6q0 12 9 16 9-4 9-16zM8 12l3 3 5-6",
  "build-helper": "M21 6a6 6 0 0 1-8 8l-8 8-3-3 8-8a6 6 0 0 1 8-8l-4 4 3 3z",
  "npm-helper": "M2 7h20v10H12v2H8v-2H2zM6 10v4M11 14v-4h3v4M18 10v4",
  "ci-helper": "M5 3v18M5 15Q19 15 19 5M16 7l3-4 3 4",
  "multimodal-reviewer": "M2 4h20v16H2zM2 17l6-7 6 7 3-4 5 5M16 8h1",
  profiler: "M2 12h5l3-9 4 18 3-9h5",
  "plan-writer": "M4 20l1-5L17 3l4 4L9 19zM14 6l4 4",
  "comprehension-coach": "M2 8l10-5 10 5-10 5zM6 11v6q6 5 12 0v-6M22 8v8",
  "claude-only": "M12 2v20M2 12h20M5 5l14 14M5 19 19 5M8 3l8 18M3 16l18-8",
  "codex-only": "M4 5h16v14H4zM7 9l3 3-3 3M13 15h4",
  "deepseek-opencode-only": "M2 10q7 7 14 0l6-5-2 8Q10 26 2 10zM7 9q3-6 7 0",
  "deepseek-pi-only": "M4 6h16M8 6v12M16 6v9a3 3 0 0 0 3 3M2 11h4",
  "antigravity-only": "M12 3 4 21h4l4-9 4 9h4L12 3zM7.5 14h9",
  "mixed-claude-codex": "M12 9C3-4-3 22 9 15L15 9C27 2 21 28 12 15",
  layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  server: "M3 4h18v6H3zM3 14h18v6H3zM6 7h1M6 17h1",
  linux: "M6 19Q3 16 8 10V7a4 4 0 0 1 8 0v3q5 6 2 9M8 19l-6 2M16 19l6 2M10 9l2 1 2-1M8 19q4 3 8 0",
  edit: "M4 20l1-5L17 3l4 4L9 19zM14 6l4 4",
  remove: "M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7",
  plus: "M5 12h14M12 5v14",
  check: "M4 12l5 5L20 6",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  close: "M6 6l12 12M6 18 18 6",
  turbo: "M11 3 2 14h6l-1 7 9-12h-6zM16 4h6M17 17h5M19 11h4",
};

function glyph(id, shimmer = false) {
  if (!id) return null;
  const effect = /quick|turbo|ci-helper|codex-only/.test(id)
    ? "dash"
    : /orchestrator|claude-only|builder|helper/.test(id)
    ? "turn"
    : /explorer|reviewer|oracle|mixed/.test(id)
    ? "scan"
    : "lift";
  return h(
    "svg",
    {
      key: id,
      className: "t3o-icon",
      "data-icon": id,
      style: { "--tone": [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0) },
      "data-effect": effect,
      viewBox: "0 0 24 24",
      width: 16,
      height: 16,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.7,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
    },
    h("path", { d: Object.hasOwn(symbols, id) ? symbols[id] : symbols.layers }),
    shimmer &&
      h("path", {
        className: "t3o-glint",
        opacity: 0,
        d: Object.hasOwn(symbols, id) ? symbols[id] : symbols.layers,
      })
  );
}

function speedIcon(value) {
  return /ultra.?fast|turbo/i.test(value) ? "turbo" : /priority|fast/i.test(value) ? "quick" : null;
}

function Dropdown({ label, current, icon, items, select, disabled, content, kind = "choice", errorId }) {
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef(null);
  const popup = React.useRef(null);
  const openAt = React.useRef(null);
  const close = () => {
    popup.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  };
  React.useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current;
    const button = trigger.current;
    const win = button.ownerDocument.defaultView;
    function position() {
      const r = button.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left, win.innerWidth - panel.offsetWidth - 8));
      const above = r.bottom + panel.offsetHeight + 12 > win.innerHeight && r.top > win.innerHeight - r.bottom;
      const preferredTop = above ? r.top - panel.offsetHeight - 5 : r.bottom + 5;
      panel.style.left = left + "px";
      panel.style.top = Math.max(8, Math.min(preferredTop, win.innerHeight - panel.offsetHeight - 8)) + "px";
      panel.style.transformOrigin = r.left + r.width / 2 - left + "px " + (above ? "bottom" : "top");
    }
    panel.showPopover({ source: button });
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    let frame = 0;
    const schedulePosition = (event) => {
      if (event?.target instanceof Node && panel.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    win.addEventListener("scroll", schedulePosition, true);
    win.addEventListener("resize", schedulePosition);
    const focus = openAt.current ?
      panel.querySelector(openAt.current === "last" ? "button:last-child" : "button") :
      panel.querySelector("input") ??
      panel.querySelector('[aria-pressed="true"], [aria-checked="true"]') ??
      panel.querySelector("button");
    focus?.focus({ preventScroll: true });
    openAt.current = null;
    if (focus && !content) panel.scrollTop = Math.max(0, focus.offsetTop - panel.clientHeight / 2);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      win.removeEventListener("scroll", schedulePosition, true);
      win.removeEventListener("resize", schedulePosition);
    };
  }, [open]);
  function navigate(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (content) return;
    const rows = [...popup.current.querySelectorAll("button")];
    const at = rows.indexOf(event.target);
    if (event.key === "Tab") {
      close();
      return;
    }
    const next = {
      ArrowDown: (at + 1) % rows.length,
      ArrowUp: (at + rows.length - 1) % rows.length,
      Home: 0,
      End: rows.length - 1,
    }[event.key];
    const matching = event.key.length === 1 && event.key.trim() && !event.metaKey && !event.ctrlKey && !event.altKey
      ? [...rows.slice(at + 1), ...rows.slice(0, at + 1)]
          .find(row => row.dataset.label.toLowerCase().startsWith(event.key.toLowerCase()))
      : null;
    if (rows[next] || matching) {
      event.preventDefault();
      (rows[next] ?? matching).focus();
    }
  }
  return h(
    React.Fragment,
    null,
    h(
      "button",
      {
        type: "button",
        ref: trigger,
        disabled,
        className: "t3-orchestrator-trigger t3o-trigger",

        "aria-label": label + ", " + current,
        "aria-invalid": errorId ? true : undefined,
        "aria-describedby": errorId,
        "aria-expanded": open,
        "aria-haspopup": content ? "dialog" : "menu",
        onKeyDown: (event) => {
          if (content || open || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
          event.preventDefault();
          trigger.current.dataset.pointerMotion = "false";
          openAt.current = event.key === "ArrowUp" ? "last" : "first";
          setOpen(true);
        },
        onClick: (event) => {
          trigger.current.dataset.pointerMotion = String(event.detail > 0);
          setOpen(!open);
        },
      },
      glyph(icon, kind === "role" || kind === "preset"),
      h("span", null, current),
      glyph("down")
    ),
    open &&
      h(
        "div",
        {
          ref: popup,
          popover: "auto",
          className: "t3o-pop t3o-" + kind,
          role: content ? "dialog" : "menu",
          "aria-label": label,
          "data-pointer-motion": trigger.current.dataset.pointerMotion,
          onToggle: (e) => {
            if (!e.currentTarget.matches(":popover-open")) setOpen(false);
          },
          onPointerDownCapture: (e) => {
            e.currentTarget.dataset.pointerMotion = "true";
          },
          onKeyDownCapture: (e) => {
            e.currentTarget.dataset.pointerMotion = "false";
            trigger.current.dataset.pointerMotion = "false";
          },
          onKeyDown: navigate,
          onPointerDown: (e) => e.stopPropagation(),
        },
        content
          ? content(close, trigger.current.dataset.pointerMotion === "true")
          : items.map((item) =>
              h(React.Fragment, { key: String(item.id) },
                item.group && h("div", {className:"t3o-menu-group",role:"presentation"},item.group),
                h(
                "button",
                {
                  type: "button",
                  role: "menuitemradio",
                  tabIndex: -1,
                  "data-label": item.label,
                  "aria-checked": item.checked,
                  onClick: () => {
                    close();
                    select(item.id);
                  },
                },
                glyph(item.icon, kind === "role" || kind === "preset"),
                h("span", null, item.label, item.detail && h("small", null, item.detail)),
                item.checked && glyph("check")
                )
              )
            )
      )
  );
}
