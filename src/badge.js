// The status chip in the corner of the Wallet page, and the panel it opens. Both live in a closed
// shadow root so the page's styles can't reach them and Wallet's scripts can't read the figures.
//
// Wallet enforces Trusted Types, which rejects HTML strings (innerHTML and friends), so everything
// is built node by node. The CSS goes in a constructed stylesheet, which a CSP without
// 'unsafe-inline' styles still allows; a <style> element is only the fallback.
const STYLE = `
  :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
    --bg: #fff; --fg: #202124; --muted: #5f6368; --line: #dadce0; --hover: #f1f3f4; --accent: #1a73e8;
    --good: #188038; --bad: #d93025; --warn: #b06000; --warn-bg: #fef7e0; --bad-bg: #fce8e6;
    font: 400 13px/18px "Google Sans Text", Roboto, Arial, sans-serif; color: var(--fg); }
  @media (prefers-color-scheme: dark) {
    :host { --bg: #2d2e31; --fg: #e8eaed; --muted: #9aa0a6; --line: #5f6368; --hover: #3c4043; --accent: #8ab4f8;
      --good: #81c995; --bad: #f28b82; --warn: #fdd663; --warn-bg: #42391b; --bad-bg: #4a2523; }
  }
  .stack { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
  button { font: inherit; color: inherit; cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .chip { display: flex; align-items: center; gap: 8px; max-width: 380px; padding: 8px 14px;
    border: 1px solid var(--line); border-radius: 18px; background: var(--bg); font-weight: 500;
    box-shadow: 0 1px 3px rgb(0 0 0 / 30%); }
  .chip:hover { background: var(--hover); }
  .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  [data-state="syncing"] .dot { background: var(--accent); animation: pulse 1s ease-in-out infinite alternate; }
  [data-state="ok"] .dot { background: var(--good); }
  [data-state="warning"] .dot { background: #f9ab00; }
  [data-state="error"] .dot { background: var(--bad); }
  .chip .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .panel { display: flex; flex-direction: column; width: 340px; max-height: min(calc(100vh - 88px), 720px);
    border: 1px solid var(--line); border-radius: 16px; background: var(--bg);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%); }
  .panel[hidden] { display: none; }
  .body { overflow: auto; overscroll-behavior: contain; padding: 16px 16px 0; }
  .bottom { padding: 0 16px 14px; }
  h2 { margin: 0 0 2px; font: 500 15px/20px "Google Sans", Roboto, Arial, sans-serif; }
  .headline { margin: 0 0 12px; color: var(--muted); }
  section { padding: 12px 0; border-top: 1px solid var(--line); }
  h3 { margin: 0 0 8px; font-size: 11px; font-weight: 500; letter-spacing: .6px; text-transform: uppercase; color: var(--muted); }
  h3 + .notes { margin-top: 0; }
  .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 12px; }
  .tile .value { display: block; font: 500 18px/24px "Google Sans", Roboto, Arial, sans-serif; font-variant-numeric: tabular-nums; }
  .tile .label { display: block; font-size: 12px; color: var(--muted); }
  .tile[data-tone="good"] .value { color: var(--good); }
  .tile[data-tone="bad"] .value { color: var(--bad); }
  .tile[data-zero] .value { color: var(--muted); font-weight: 400; }
  .notes { margin: 8px 0 0; padding: 0; list-style: none; color: var(--muted); font-size: 12px; }
  .problem { margin: 0 0 12px; padding: 10px 12px; border-radius: 8px; background: var(--warn-bg); }
  .problem[data-state="error"] { background: var(--bad-bg); }
  .problem strong { display: block; color: var(--warn); }
  .problem[data-state="error"] strong { color: var(--bad); }
  .problem ul { margin: 6px 0 0; padding-left: 18px; font-size: 12px; overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 12px; border-top: 1px solid var(--line); }
  .actions button { padding: 6px 12px; border: 1px solid var(--line); border-radius: 16px; background: var(--bg); color: var(--accent); font-weight: 500; }
  .actions button:hover { background: var(--hover); }
  .actions button.primary { border-color: var(--accent); background: var(--accent); color: var(--bg); }
  .actions button:disabled { opacity: .5; cursor: default; }
  .footer { margin: 10px 0 0; color: var(--muted); font-size: 12px; }
  @keyframes pulse { to { opacity: .3; } }
  @media (prefers-reduced-motion: reduce) { [data-state="syncing"] .dot { animation: none; } }
`;

/**
 * `onAction(id)` runs when a panel button is pressed; ids come from the view's `actions`.
 * The chip toggles the panel; Escape or a click elsewhere closes it.
 */
export function createBadge(document, { onAction }) {
  const make = (tag, attributes = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value !== null && value !== undefined && value !== false) node.setAttribute(name, value === true ? "" : String(value));
    }
    node.append(...children.filter(child => child !== null && child !== undefined));
    return node;
  };

  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  addStyles(document, root);

  const text = make("span", { class: "text" });
  const chip = make("button", { type: "button", class: "chip", "aria-live": "polite", "aria-expanded": "false", "aria-controls": "panel" },
    make("span", { class: "dot", "aria-hidden": "true" }), text);
  const panel = make("div", { class: "panel", id: "panel", role: "region", "aria-label": "Google Wallet export status", hidden: true });
  root.append(make("div", { class: "stack" }, panel, chip));

  let view = null;
  let state = null;

  chip.addEventListener("click", () => (panel.hidden ? open() : close()));
  // Keys pressed inside the shadow root reach the host retargeted.
  host.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) {
      close();
      chip.focus();
    }
  });
  document.addEventListener("pointerdown", event => {
    if (!panel.hidden && !event.composedPath().includes(host)) close();
  }, true);

  function open() {
    panel.hidden = false;
    chip.setAttribute("aria-expanded", "true");
    render();
  }

  function close() {
    panel.hidden = true;
    chip.setAttribute("aria-expanded", "false");
  }

  function render() {
    if (panel.hidden || !view) return;
    const tile = ({ label, value, tone, hint }) =>
      make("div", { class: "tile", "data-tone": tone, "data-zero": value === 0, title: hint },
        make("span", { class: "value" }, typeof value === "number" ? value.toLocaleString() : String(value)),
        make("span", { class: "label" }, label));

    // Actions stay in reach below the figures, which scroll when the window is short.
    panel.replaceChildren(make("div", { class: "body" },
      make("h2", {}, "Google Wallet export"),
      make("p", { class: "headline" }, view.headline),
      view.problem && make("div", { class: "problem", role: "alert", "data-state": state },
        make("strong", {}, view.problem.title),
        view.problem.summary,
        make("ul", {}, ...view.problem.lines.map(line => make("li", {}, line)))),
      ...view.sections.map(section => make("section", {},
        make("h3", {}, section.title),
        section.tiles.length ? make("div", { class: "tiles" }, ...section.tiles.map(tile)) : null,
        section.notes.length ? make("ul", { class: "notes" }, ...section.notes.map(note => make("li", {}, note))) : null))),
    make("div", { class: "bottom" },
      make("div", { class: "actions" }, ...view.actions.map(action => {
        const button = make("button", { type: "button", class: action.primary ? "primary" : null, disabled: action.disabled, title: action.hint, "data-action": action.id }, action.label);
        button.addEventListener("click", () => onAction(action.id));
        return button;
      })),
      make("p", { class: "footer" }, view.footer)));
  }

  return {
    show(nextState, message, title = message) {
      state = nextState;
      chip.dataset.state = nextState;
      text.textContent = message;
      chip.title = title;
      if (!host.isConnected) document.body.append(host);
      render();
    },
    /** The panel's content: the output of statusView(). */
    setView(nextView) {
      view = nextView;
      render();
    },
    hide() {
      close();
      host.remove();
    },
    /** Brings back what was last shown, after hide(). */
    reveal() {
      if (state && !host.isConnected) document.body.append(host);
    },
    open,
    close,
    /** Presses a panel button the way a user would, opening the panel first. */
    press(id) {
      open();
      const button = panel.querySelector(`[data-action="${id}"]`);
      if (!button || button.disabled) return false;
      button.click();
      return true;
    },
    get state() {
      if (!host.isConnected) return null;
      return { state, message: text.textContent, title: chip.title, open: !panel.hidden, panelText: panel.hidden ? null : visibleText(panel) };
    },
  };
}

function addStyles(document, root) {
  const { CSSStyleSheet } = document.defaultView;
  if (CSSStyleSheet && "adoptedStyleSheets" in root) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(STYLE);
      root.adoptedStyleSheets = [sheet];
      return;
    } catch {
      // Constructable stylesheets unsupported here; fall back to a <style> element.
    }
  }
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);
}

// The panel's words separated by spaces, e.g. "20 read 0 unreadable": what a reader sees.
function visibleText(node) {
  const walker = node.ownerDocument.createTreeWalker(node, 4 /* NodeFilter.SHOW_TEXT */);
  const words = [];
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim();
    if (text) words.push(text);
  }
  return words.join(" ");
}
