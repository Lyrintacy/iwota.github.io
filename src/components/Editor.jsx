import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import images from "virtual:images";
import { ANCHORS, COLORS, DEFAULT_DESIGN, DEFAULT_UI, DEFAULT_LINK, DEFAULT_MOBILE, DEFAULT_SPEED, DEFAULT_TEXT, ROLES, SIZE_UNITS, TYPES, UNITS, formatAt, isBand, isContent, newItem, newSection, opensFullScreen, pageSlug, removeColour, toggleFormat, wrapBox, unwrapBox, parseAspect, uid, DEFAULT_CARD, cardsOf, textStyles, TEXT_TAGS, styleOf, BUILTIN_TEXT_STYLES } from "../lib/model.js";
import { hasExt, useMedia } from "../lib/media.js";
import { fontFamily, mirrorPlacement, orderedItems, slideBands } from "../lib/model.js";

const TYPE_LABEL = {
  button: "Button",
  text: "Text",
  image: "Image",
  gif: "GIF",
  video: "Video",
  animated: "Animated image",
};
const HORIZONTAL = {
  start: "Left",
  center: "Centre",
  end: "Right",
  stretch: "Left + right",
};
const VERTICAL = {
  start: "Top",
  center: "Middle",
  end: "Bottom",
  stretch: "Top + bottom",
};
const PIVOTS = [
  [0, 0],
  [50, 0],
  [100, 0],
  [0, 50],
  [50, 50],
  [100, 50],
  [0, 100],
  [50, 100],
  [100, 100],
];
const TEXT_SIZE_LABELS = {
  body: "Body text",
  h1: "Heading 1",
  h2: "Heading 2",
  h3: "Heading 3",
};
// [value, label, colour]: the colour is shown as a swatch next to the picker.
const paletteOptions = (site) =>
  site.palette.map((c, i) => [String(i + 1), `${i + 1} · ${c}`, c]);

function download(name, text) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Moves the entry at `from` to position `to` of a list (a new array).
function moveIdx(list, from, to) {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

// Drag and drop for a list that has an order. Drag the grip of a row onto another row to
// move it there. Call it at the top of a component: it returns a function from a row's
// index to the props for its grip (`handle`) and for the row itself (`row`).
function useReorder(onMove, enabled = true) {
  // A ref, not state: the drop must see the row that was dragged at once.
  const from = useRef(null);
  const [active, setActive] = useState(null);
  return (index) => ({
    dragging: active === index,
    handle: enabled
      ? {
          draggable: true,
          title: "Drag to reorder",
          onDragStart: (e) => {
            from.current = index;
            setActive(index);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", String(index));
          },
          onDragEnd: () => {
            from.current = null;
            setActive(null);
          },
        }
      : {},
    row: enabled
      ? {
          onDragOver: (e) => {
            if (from.current !== null) e.preventDefault();
          },
          onDrop: (e) => {
            e.preventDefault();
            const start = from.current;
            from.current = null;
            setActive(null);
            if (start !== null && start !== index) onMove(start, index);
          },
        }
      : {},
  });
}

function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

const parseNumber = (t) => (t.trim() === "" || t === "-" ? NaN : Number(t));

// Free typing (the field can be empty while editing). The − button adds or
// removes the minus sign at the start. Only valid numbers reach the config.
function NumberField({ label, value, onChange }) {
  const [text, setText] = useState(String(value ?? 0));
  useEffect(() => {
    if (parseNumber(text) !== value) setText(String(value ?? 0));
  }, [value]);
  const update = (t) => {
    setText(t);
    const n = parseNumber(t);
    if (!Number.isNaN(n)) onChange(n);
  };
  return (
    <Field label={label}>
      <span className="num">
        <input
          type="text"
          inputMode="decimal"
          value={text}
          onChange={(e) => update(e.target.value)}
          onBlur={() => setText(String(value ?? 0))}
        />
        <button
          type="button"
          aria-label="Toggle minus sign"
          title="Add or remove the minus sign"
          onClick={() =>
            update(text.startsWith("-") ? text.slice(1) : `-${text}`)
          }
        >
          −
        </button>
      </span>
    </Field>
  );
}

// Optional panning. The checkbox is per axis; the speed (px moved per px scrolled)
// can be negative, which reverses the direction.
function PanControl({ axis, pan, speed, onChange }) {
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={!!pan}
          onChange={(e) => onChange({ [`scroll${axis}`]: e.target.checked })}
        />
        Pan when scrolling ({axis})
      </label>
      {pan && (
        <NumberField
          label={`Pan speed ${axis} (− = opposite way)`}
          value={speed ?? DEFAULT_SPEED}
          onChange={(v) => onChange({ [`speed${axis}`]: v })}
        />
      )}
    </>
  );
}

// Copies a component, or a whole screen overlay with its components, from another tab into
// this one. Copies get their own ids. With "Include phone changes" (on by default) they keep
// their phone changes. A copy stays linked to its original: "Update from the original" brings
// it up to date. A band's frame is not on this tab, so a copy from a band goes on the page.
function CopyFromTab({ pagesApi, page, setPage, setSelectedId, setSelectedSectionId, disabled }) {
  const others = pagesApi.tabs.filter((id) => id !== pagesApi.active && pagesApi.pages[id]);
  const [tabId, setTabId] = useState("");
  const [choice, setChoice] = useState("");
  const [withPhone, setWithPhone] = useState(true);
  const src = tabId ? pagesApi.pages[tabId] : null;
  const overlays = (src?.sections || []).filter((s) => !isBand(s));
  const overlayIds = new Set(overlays.map((s) => s.id));
  const items = (src?.items || []).filter((i) => !overlayIds.has(i.parent));
  const copyItem = (itemId) => {
    const it = items.find((i) => i.id === itemId);
    if (!it) return;
    const newId = uid(it.type);
    const made = { ...structuredClone(it), id: newId, copyOf: { tab: tabId, id: itemId, phone: withPhone } };
    const here = (page.sections || []).map((s) => s.id);
    if (made.parent && !here.includes(made.parent)) made.parent = "";
    const phoneCopy = withPhone ? src.mobile?.items?.[itemId] : undefined;
    setPage((p) => ({
      ...p,
      items: [...p.items, made],
      ...(phoneCopy
        ? {
            mobile: {
              ...p.mobile,
              items: { ...(p.mobile?.items || {}), [newId]: structuredClone(phoneCopy) },
            },
          }
        : {}),
    }));
    setSelectedId(newId);
  };
  const copyOverlay = (sec) => {
    const newSecId = uid("section");
    const kids = (src.items || []).filter((i) => i.parent === sec.id);
    const ids = {};
    kids.forEach((k) => (ids[k.id] = uid(k.type)));
    const newSec = {
      ...structuredClone(sec),
      id: newSecId,
      copyOf: { tab: tabId, id: sec.id, phone: withPhone },
    };
    const newItems = kids.map((k) => ({
      ...structuredClone(k),
      id: ids[k.id],
      parent: newSecId,
      copyOf: { tab: tabId, id: k.id, phone: withPhone },
    }));
    const phoneItems = {};
    if (withPhone)
      kids.forEach((k) => {
        const o = src.mobile?.items?.[k.id];
        if (o) phoneItems[ids[k.id]] = structuredClone(o);
      });
    const phoneSec = withPhone ? src.mobile?.sections?.[sec.id] : undefined;
    setPage((p) => ({
      ...p,
      sections: [...(p.sections || []), newSec],
      items: [...p.items, ...newItems],
      mobile: {
        ...p.mobile,
        sections: {
          ...(p.mobile?.sections || {}),
          ...(phoneSec ? { [newSecId]: structuredClone(phoneSec) } : {}),
        },
        items: { ...(p.mobile?.items || {}), ...phoneItems },
      },
    }));
    setSelectedSectionId(newSecId);
  };
  const copy = () => {
    const [kind, id] = choice.split(":");
    if (kind === "overlay") {
      const sec = overlays.find((s) => s.id === id);
      if (sec) copyOverlay(sec);
    } else if (kind === "item") copyItem(id);
    setChoice("");
  };
  if (!others.length)
    return <p className="hint">Add another tab to copy components between tabs.</p>;
  return (
    <Group title="Copy from another tab">
      <Select
        label="From tab"
        value={tabId}
        options={[["", "Choose a tab"], ...others.map((id) => [id, pagesApi.pages[id].title || id])]}
        onChange={(v) => {
          setTabId(v);
          setChoice("");
        }}
      />
      <Select
        label="What to copy"
        value={choice}
        options={[
          ["", tabId ? "Choose a component or overlay" : "Choose a tab first"],
          ...overlays.map((s) => [
            `overlay:${s.id}`,
            `Screen overlay (with all its components) · ${s.id}`,
          ]),
          ...items.map((it) => [`item:${it.id}`, `${TYPE_LABEL[it.type] || it.type} · ${it.id}`]),
        ]}
        onChange={setChoice}
      />
      <Check
        label="Include phone changes"
        checked={withPhone}
        onChange={setWithPhone}
      />
      <button disabled={disabled || !choice} onClick={copy}>
        Copy into this tab
      </button>
      <p className="hint">
        Copies a component, or a screen overlay with everything in it. Sections and links to other
        tabs are not copied. Not available in phone mode.
      </p>
    </Group>
  );
}

// Shows that an element was copied from another tab, with a way to bring it up to date.
function CopyNote({ copyOf, title, available, disabled, onRefresh }) {
  if (!copyOf) return null;
  return (
    <div className="override-note">
      <p>
        Copied from <strong>{title || "another tab"}</strong>
        {copyOf.phone ? " (with phone changes)" : ""}. Changes to the original are not applied
        until you update.
      </p>
      <button disabled={disabled || !available} onClick={onRefresh}>
        Update from the original
      </button>
      {!available && <p className="hint">The original tab is no longer open.</p>}
    </div>
  );
}

// Names for the fields a phone can change, for the list of overwritten fields.
const FIELD_NAMES = {
  h: "horizontal position", v: "vertical position", rotate: "rotation", shrink: "auto size",
  text: "text", size: "size", color: "colour", font: "font", align: "alignment", level: "level",
  file: "file", fit: "fit", radius: "round corners", caption: "caption",
  captionPosition: "caption position", captionColour: "caption colour", captionSize: "caption size",
  link: "link", fx: "hover and button effects", name: "name", parent: "parent",
  hoverOnly: "hover only", thumbnail: "thumbnail", button: "button", emptyColour: "empty colour",
  scrollX: "pan X", scrollY: "pan Y", speedX: "pan speed X", speedY: "pan speed Y",
  background: "background", texture: "texture", overlay: "overlay", start: "start",
  height: "height", anchor: "anchor", poster: "poster", controls: "controls", loop: "loop",
  autoplay: "autoplay", alt: "description", offsetX: "offset X", offsetY: "offset Y",
};

// The fields a phone overrides on this element, with a reset for all of them (in Phone mode).
function OverrideNote({ overrides, canReset, onReset }) {
  const keys = Object.keys(overrides || {});
  if (!keys.length) return null;
  return (
    <div className="override-note">
      <p>
        <strong>Phone changes:</strong> {keys.map((k) => FIELD_NAMES[k] || k).join(", ")}.
      </p>
      <button className="danger" disabled={!canReset} onClick={onReset}>
        Reset all phone changes here
      </button>
      {!canReset && <p className="hint">Switch to Phone mode to reset them.</p>}
    </div>
  );
}

// A tick box with a label (searchable, like the other fields).
function Check({ label, checked, onChange }) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={!!checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

// Light text on dark colours, dark text on light ones.
const inkOn = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#111";
  const n = parseInt(m[1], 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? "#111" : "#fff";
};

function Select({ label, value, options, onChange }) {
  // Palette options carry their colour: show every colour as a square, the chosen one marked.
  if (options.some((o) => o[2])) {
    return (
      <div className="field">
        <span>{label}</span>
        <div className="swatch-grid" role="radiogroup" aria-label={label}>
          {options.map(([v, l, hex]) => {
            const on = String(value) === String(v);
            return (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={on}
                title={l}
                className={`swatch-pick ${on ? "on" : ""} ${hex ? "" : "none"}`}
                style={hex ? { background: hex, color: inkOn(hex) } : undefined}
                onClick={() => onChange(v)}
              >
                {hex ? v : l}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  // A palette option has a colour: show it as a small square beside the picker.
  const swatch = options.find(([v]) => v === String(value))?.[2];
  return (
    <Field label={label}>
      <span className="select-row">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        {swatch && <span className="swatch" style={{ background: swatch }} aria-hidden="true" />}
      </span>
    </Field>
  );
}

// Keeps partial typing local; only valid #RRGGBB values reach the config.
function HexField({ value, onValid }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onValid(e.target.value);
      }}
    />
  );
}

function AxisFields({ title, axisValue = {}, labels, onChange }) {
  const a = axisValue;
  return (
    <fieldset className="axis">
      <legend>{title}</legend>
      <Select
        label="Pin to"
        value={a.anchor}
        options={ANCHORS.map((v) => [v, labels[v]])}
        onChange={(anchor) => onChange({ anchor })}
      />
      <NumberField
        label={
          a.anchor === "center"
            ? "Shift (− = left/up, + = right/down)"
            : "Offset"
        }
        value={a.offset}
        onChange={(offset) => onChange({ offset })}
      />
      {a.anchor === "stretch" && (
        <NumberField
          label="Offset from the other edge"
          value={a.offsetEnd}
          onChange={(offsetEnd) => onChange({ offsetEnd })}
        />
      )}
      <Select
        label="Offset unit"
        value={a.unit}
        options={UNITS.map((u) => [u, u === "%" ? "% of frame" : "px"])}
        onChange={(unit) => onChange({ unit })}
      />
      {a.anchor !== "stretch" && (
        <>
          <NumberField
            label="Size"
            value={a.size}
            onChange={(size) => onChange({ size })}
          />
          <Select
            label="Size unit"
            value={a.sizeUnit}
            options={SIZE_UNITS.map((u) => [u, u === "%" ? "% of frame" : u])}
            onChange={(sizeUnit) => onChange({ sizeUnit })}
          />
        </>
      )}
    </fieldset>
  );
}

const FORMATS = [
  ["bold", "Bold", (f) => f.bold],
  ["italic", "Italic", (f) => f.italic],
  ["s", "Secondary", (f) => f.colour === "secondary"],
  ["h", "Highlight", (f) => f.colour === "highlight"],
];

// A row of colour squares: the chosen one is outlined. Options are [number, label, hex].
function SwatchRow({ label, value, options, onChange }) {
  return (
    <div className="swatch-row">
      <span className="swatch-label">{label}</span>
      {options.map(([v, l, hex]) => (
        <button
          key={v}
          type="button"
          title={l}
          aria-label={l}
          aria-pressed={Number(v) === value}
          className={`swatch-pick ${Number(v) === value ? "on" : ""}`}
          style={{ background: hex }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(Number(v))}
        />
      ))}
    </div>
  );
}

// A width:height aspect ratio for a card ("1:1", "1:2", "9:11"). Empty = the button's shape.
function AspectField({ value, onChange }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = !text.trim() || parseAspect(text) !== null;
  return (
    <Field label="Aspect ratio, width:height (e.g. 1:1, 1:2, 9:11; empty = the button's shape)">
      <input
        type="text"
        value={text}
        placeholder="1:1"
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value.trim() || parseAspect(e.target.value) !== null) onChange(e.target.value.trim());
        }}
      />
      {!valid && <span className="hint warn">Use two numbers with a colon, like 9:11.</span>}
    </Field>
  );
}

function TextEditor({ item, onChange, setStatus, fonts = [], styles = [], palette = [] }) {
  const ref = useRef(null);
  const [sel, setSel] = useState({ s: 0, e: 0 });
  const flags = formatAt(item.text, sel.s, sel.e);
  const track = (el) => setSel({ s: el.selectionStart, e: el.selectionEnd });

  // Press once to apply to the selection, press again to remove it.
  const apply = (kind) => {
    const el = ref.current;
    const r = toggleFormat(item.text, el.selectionStart, el.selectionEnd, kind);
    if (!r) {
      setStatus("Select some text first, then press a format button.");
      return;
    }
    setStatus("");
    onChange({ text: r.text });
    setSel({ s: r.s, e: r.e });
    requestAnimationFrame(() => el.setSelectionRange(r.s, r.e));
  };

  // Boxes: the selection gets a box in palette colour `boxBg`, its text in `boxFg`.
  const [boxBg, setBoxBg] = useState(2);
  const [boxFg, setBoxFg] = useState(1);
  const applyBox = () => {
    const el = ref.current;
    const r = wrapBox(item.text, el.selectionStart, el.selectionEnd, boxBg, boxFg);
    if (!r) {
      setStatus("Select some text first. A box cannot go inside a colour or another box.");
      return;
    }
    setStatus("");
    onChange({ text: r.text });
    setSel({ s: r.s, e: r.e });
    requestAnimationFrame(() => el.setSelectionRange(r.s, r.e));
  };
  const removeBox = () => {
    const el = ref.current;
    const r = unwrapBox(item.text, el.selectionStart, el.selectionEnd);
    if (!r) {
      setStatus("Put the caret inside a box first.");
      return;
    }
    setStatus("");
    onChange({ text: r.text });
    setSel({ s: r.s, e: r.e });
    requestAnimationFrame(() => el.setSelectionRange(r.s, r.e));
  };

  return (
    <>
      <div className="toolbar">
        {FORMATS.map(([kind, label, on]) => (
          <button
            key={kind}
            type="button"
            className={on(flags) ? "on" : ""}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply(kind)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => apply("n")}
        >
          Clear colour
        </button>
      </div>
      <div className="toolbar box-tools">
        <SwatchRow label="Box colour" value={boxBg} options={palette} onChange={setBoxBg} />
        <SwatchRow label="Text colour" value={boxFg} options={palette} onChange={setBoxFg} />
        <span
          className="box-sample"
          style={{
            background: palette.find(([v]) => Number(v) === boxBg)?.[2],
            color: palette.find(([v]) => Number(v) === boxFg)?.[2],
          }}
        >
          Sample
        </span>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={applyBox}>
          Put selection in a box
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={removeBox}>
          Remove box
        </button>
      </div>
      <p className="hint">Each box moves and changes shape on its own. Boxes can't nest inside colours or other boxes.</p>
      <Field label="Text (select words, then press a format button)">
        <textarea
          ref={ref}
          rows={5}
          value={item.text}
          onChange={(e) => {
            onChange({ text: e.target.value });
            track(e.target);
          }}
          onSelect={(e) => track(e.target)}
        />
      </Field>
      <Select
        label="Font"
        value={item.font || ""}
        options={[["", "Style default (see Text styles)"], ...fonts.map((f) => [f.id, f.name || f.id])]}
        onChange={(font) => onChange({ font })}
      />
      <Select
        label="Text family"
        value={item.level}
        options={(styles.length ? styles : textStyles({})).map((s) => [s.id === "body" ? "p" : s.id, s.name])}
        onChange={(level) => onChange({ level })}
      />
      <Select
        label="Alignment"
        value={item.align}
        options={[
          ["left", "Left"],
          ["center", "Centre"],
          ["right", "Right"],
        ]}
        onChange={(align) => onChange({ align })}
      />
      {(() => {
        const list = styles.length ? styles : textStyles({});
        const fam = styleOf(list, item.level);
        const ownSize = item.size !== undefined && item.size !== null && item.size !== "";
        return (
          <>
            <Check
              label={`Own size (otherwise the family's ${fam.size}px)`}
              checked={ownSize}
              onChange={(on) => onChange({ size: on ? fam.size : undefined })}
            />
            {ownSize && (
              <NumberField label="Size (px)" value={item.size} onChange={(v) => onChange({ size: Math.max(1, v) })} />
            )}
            <Select
              label="Colour"
              value={item.color === undefined || item.color === null ? "" : String(item.color)}
              options={[
                ["", `Family colour (palette ${fam.colour})`],
                ...palette,
                ...(COLORS.includes(item.color) ? [[item.color, `${item.color} (older setting)`]] : []),
              ]}
              onChange={(v) => onChange({ color: v === "" ? "" : COLORS.includes(v) ? v : Number(v) })}
            />
          </>
        );
      })()}
    </>
  );
}

// Every file under public/images (any folder, and the top level too), offered as
// suggestions. Without an extension, the first existing file of the type is used.
const KINDS = {
  image: /\.(png|jpe?g|gif)$/i,
  picture: /\.(png|jpe?g|gif|mp4|webm)$/i,
  gif: /\.gif$/i,
  video: /\.(mp4|webm)$/i,
  anim: /\.(mp4|webm|webp|png|gif)$/i,
};
function imageChoices(type) {
  const files = images.filter((f) => KINDS[type]?.test(f));
  const base = (f) => f.replace(/\.[^./]+$/, "");
  const count = {};
  files.forEach((f) => (count[base(f)] = (count[base(f)] || 0) + 1));
  // A name shared by two files keeps its extension, so the choice is exact.
  return files.map((f) => (count[base(f)] > 1 ? f : base(f)));
}

// Typing without an extension: the first existing file (png, jpeg, jpg; mp4,
// webm for video) is found and its extension is written into the config.
function FilePath({ label, value: rawValue, type, onChange, placeholder }) {
  const value = typeof rawValue === "string" ? rawValue : String(rawValue ?? "");
  const { url, ext } = useMedia(type, value);
  const listId = `files-${type}`;
  useEffect(() => {
    if (ext && value.trim() && !hasExt(value))
      onChange(`${value.trim()}.${ext}`);
  }, [ext]);
  return (
    <>
      <Field label={label}>
        <input
          list={listId}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      <datalist id={listId}>
        {imageChoices(type).map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className="file-preview">
        {url && !/\.(mp4|webm)$/i.test(url) && <img src={url} alt="" />}
        <span className="hint">
          {value.trim() ? (
            <>
              Uses <code>{url}</code>
            </>
          ) : (
            "Pick from the list or type folder/name. Extension optional."
          )}
        </span>
      </div>
    </>
  );
}

// Round corners: one radius, or each corner on its own (images, GIFs, videos).
function CornerFields({ value, onChange }) {
  const separate = !!value && typeof value === "object";
  const uniform = separate ? value.tl || 0 : Number(value) || 0;
  const corners = separate ? value : { tl: uniform, tr: uniform, br: uniform, bl: uniform };
  const each = (key) => (v) => onChange({ ...corners, [key]: Math.max(0, v) });
  return (
    <fieldset className="axis">
      <legend>Round corners</legend>
      {!separate && (
        <NumberField label="Radius (px, all corners)" value={uniform} onChange={(v) => onChange(Math.max(0, v))} />
      )}
      <Check
        label="Set each corner separately"
        checked={separate}
        onChange={(on) => onChange(on ? { ...corners } : uniform)}
      />
      {separate && (
        <>
          <NumberField label="Top left (px)" value={corners.tl} onChange={each("tl")} />
          <NumberField label="Top right (px)" value={corners.tr} onChange={each("tr")} />
          <NumberField label="Bottom right (px)" value={corners.br} onChange={each("br")} />
          <NumberField label="Bottom left (px)" value={corners.bl} onChange={each("bl")} />
        </>
      )}
    </fieldset>
  );
}

// Where a button goes when clicked: nothing, a web address, or a section's top.
function LinkFields({ value, sections, pages = [], onChange }) {
  const set = (v) => onChange({ ...value, ...v });
  return (
    <fieldset className="axis">
      <legend>Link when clicked</legend>
      <Select
        label="Action"
        value={value.kind || "none"}
        options={[
          ["none", "Nothing"],
          ["url", "Open a web address"],
          ["section", "Go to the top of a section"],
          ["page", "Open another tab"],
        ]}
        onChange={(kind) => set({ kind })}
      />
      {value.kind === "url" && (
        <>
          <Field label="Web address (https://…)">
            <input
              value={value.url || ""}
              onChange={(e) => set({ url: e.target.value })}
            />
          </Field>
          <Check
            label="Open in a new tab"
            checked={value.newTab}
            onChange={(newTab) => set({ newTab })}
          />
        </>
      )}
      {value.kind === "page" && (
        <>
          <Select
            label="Tab"
            value={value.page || ""}
            options={[["", "Choose a tab"], ...pages]}
            onChange={(page) => set({ page })}
          />
          <Check
            label="Open in a new tab"
            checked={value.newTab}
            onChange={(newTab) => set({ newTab })}
          />
        </>
      )}
      {value.kind === "section" && (
        <Select
          label="Section"
          value={value.section || ""}
          options={[
            ["", "Choose a section"],
            ...sections.filter(isBand).map((x) => [x.id, x.name || "Section"]),
          ]}
          onChange={(section) => set({ section })}
        />
      )}
    </fieldset>
  );
}

// The cards that open over a button. A button can have several; each has its own
// look. They open together, later ones on top. Clickable: clicking the card counts as a
// click on the button. A card that is not clickable lets clicks pass through it.
function CardsFields({ fx = {}, palette, onChange }) {
  const cards = cardsOf(fx);
  // Saves the list and drops the older card fields, so they are not kept in the file.
  const legacy = Object.fromEntries(
    Object.keys(fx)
      .filter((k) => k === "card" || k === "waitFlash" || /^card[A-Z]/.test(k))
      .map((k) => [k, undefined]),
  );
  const save = (next) => onChange({ ...legacy, cards: next });
  const cardRow = useReorder((from, to) => save(moveIdx(cards, from, to)));
  const patch = (i, p) => save(cards.map((c, k) => (k === i ? { ...c, ...p } : c)));
  const num = (i, key) => (v) => patch(i, { [key]: Math.max(0, v) });
  const move = (i, d) => {
    const next = [...cards];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const remove = (i) => save(cards.filter((_, k) => k !== i));
  const add = () => save([...cards, { ...DEFAULT_CARD }]);
  return (
    <div className="cards-list">
      {cards.length === 0 && <p className="hint">No cards: hovering the button opens nothing.</p>}
      {cards.map((c, i) => (
        <details
          className={`group card-edit ${cardRow(i).dragging ? "dragging" : ""}`}
          key={i}
          {...cardRow(i).row}
        >
          <summary>
            <span className="grip" {...cardRow(i).handle}>
              ⋮⋮
            </span>
            Card {i + 1}
            {c.clickable ? " (clickable)" : ""}
          </summary>
          <div className="group-body">
          <Check
            label="Wait for the button's flash to finish before this card opens"
            checked={c.waitFlash}
            onChange={(waitFlash) => patch(i, { waitFlash })}
          />
          <Check
            label="Clicking this card counts as a click on the button (its link runs, the button flashes)"
            checked={c.clickable}
            onChange={(clickable) => patch(i, { clickable })}
          />
          <NumberField label="Card size (times the button)" value={c.scale} onChange={(v) => patch(i, { scale: Math.max(1, v) })} />
          <Check
            label="Unlimited: the card can grow past any size and is not kept on the screen (the size number multiplies it)"
            checked={!!c.unlimited}
            onChange={(unlimited) => patch(i, { unlimited })}
          />
          <AspectField value={c.aspect || ""} onChange={(aspect) => patch(i, { aspect })} />
          {!c.unlimited && (
          <Select
            label="Keep the card on screen by"
            value={c.fit || "both"}
            options={[
              ["none", "Not at all"],
              ["x", "Width"],
              ["y", "Height"],
              ["both", "Width and height"],
            ]}
            onChange={(fit) => patch(i, { fit })}
          />
          )}
          <FilePath
            label="Card picture, GIF or video (optional, else the button image). A video needs its extension: .mp4 or .webm"
            value={c.file || ""}
            type="picture"
            placeholder="0/card"
            onChange={(file) => patch(i, { file })}
          />
          <Select
            label="Card background"
            value={String(c.background ?? 0)}
            options={[["0", "Transparent (a PNG shows its own shape)"], ...palette]}
            onChange={(n) => patch(i, { background: Number(n) })}
          />
          <Select
            label="Card picture fit"
            value={c.imageFit || "cover"}
            options={[
              ["cover", "Fill the card (crops the picture)"],
              ["contain", "Fit inside (keeps the whole picture)"],
            ]}
            onChange={(imageFit) => patch(i, { imageFit })}
          />
          <NumberField label="Open duration (ms)" value={c.openMs} onChange={num(i, "openMs")} />
          <NumberField label="Close duration (ms)" value={c.closeMs} onChange={num(i, "closeMs")} />
          <NumberField label="Corner radius (px)" value={c.radius} onChange={num(i, "radius")} />
          <Check label="Tilt with the cursor" checked={c.tilt} onChange={(tilt) => patch(i, { tilt })} />
          {c.tilt && <NumberField label="Tilt strength (%)" value={c.tiltStrength} onChange={num(i, "tiltStrength")} />}
          <Check label="Shake when it opens" checked={c.shake} onChange={(shake) => patch(i, { shake })} />
          {c.shake && (
            <>
              <NumberField label="Shake duration (ms)" value={c.shakeMs} onChange={num(i, "shakeMs")} />
              <NumberField label="Shake strength (%)" value={c.shakeAmount} onChange={num(i, "shakeAmount")} />
            </>
          )}
          <Check label="Moving band across the card" checked={c.shine} onChange={(shine) => patch(i, { shine })} />
          {c.shine && (
            <>
              <Select
                label="Band colour"
                value={String(c.shineColour ?? 4)}
                options={palette}
                onChange={(n) => patch(i, { shineColour: Number(n) })}
              />
              <NumberField label="Band width (% of the card)" value={c.shineWidth} onChange={num(i, "shineWidth")} />
              <NumberField label="Band speed: time to cross (ms)" value={c.shineMs} onChange={num(i, "shineMs")} />
              <NumberField label="Band slant (degrees)" value={c.slant} onChange={num(i, "slant")} />
            </>
          )}
          <Check label="Colour flash when it opens" checked={c.flash} onChange={(flash) => patch(i, { flash })} />
          {c.flash && (
            <>
              <Select
                label="Flash colour (also the click flash colour)"
                value={String(c.flashColour ?? 3)}
                options={palette}
                onChange={(n) => patch(i, { flashColour: Number(n) })}
              />
              <NumberField label="Flash duration (ms)" value={c.flashMs} onChange={num(i, "flashMs")} />
            </>
          )}
          <div className="row">
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)}>
              Move up
            </button>
            <button type="button" disabled={i === cards.length - 1} onClick={() => move(i, 1)}>
              Move down
            </button>
            <button type="button" onClick={() => remove(i)}>
              Remove card {i + 1}
            </button>
          </div>
          </div>
        </details>
      ))}
      <div className="row">
        <button type="button" onClick={add}>
          Add a card
        </button>
      </div>
    </div>
  );
}

// Text families: each has a default size, font and colour. A text item uses its family's
// settings unless it sets its own. Each family folds away; any family can be removed.
function TextFamiliesFields({ site, setSite, palette = [] }) {
  const [name, setName] = useState("");
  const [newTag, setNewTag] = useState("p");
  const styles = textStyles(site);
  const hidden = BUILTIN_TEXT_STYLES.filter((x) => site.textFamilies?.[x.id]?.removed === true);
  const fontOptions = (site.fonts || []).map((f) => [f.id, f.name || f.id]);
  // Writes one setting of a family; the family's other settings are kept as they are.
  const edit = (id, patch) =>
    setSite((s) => {
      const cur = textStyles(s).find((x) => x.id === id) || {};
      return {
        ...s,
        textFamilies: {
          ...(s.textFamilies || {}),
          [id]: {
            name: cur.name,
            tag: cur.tag,
            size: cur.size,
            colour: cur.colour,
            ...(s.textFamilies?.[id] || {}),
            ...patch,
          },
        },
      };
    });
  const add = () => {
    const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "family";
    setSite((s) => {
      const ids = textStyles(s).map((x) => x.id);
      let id = base;
      for (let n = 2; ids.includes(id); n++) id = `${base}-${n}`;
      const label = name.trim() || "Family";
      return {
        ...s,
        textStyles: [...(s.textStyles || []), { id, name: label, tag: newTag }],
        textFamilies: {
          ...(s.textFamilies || {}),
          [id]: { name: label, tag: newTag, size: 16, colour: palette[0] ? Number(palette[0][0]) : 1, font: "" },
        },
      };
    });
    setName("");
  };
  // A built-in family is hidden (restorable); a family added by you is deleted.
  const remove = (id) => {
    if (BUILTIN_TEXT_STYLES.some((x) => x.id === id)) return edit(id, { removed: true });
    setSite((s) => {
      const text = { ...(s.text || {}) };
      const textFonts = { ...(s.textFonts || {}) };
      const textFamilies = { ...(s.textFamilies || {}) };
      delete text[id];
      delete textFonts[id];
      delete textFamilies[id];
      return { ...s, text, textFonts, textFamilies, textStyles: (s.textStyles || []).filter((x) => x.id !== id) };
    });
  };
  return (
    <>
      <p className="hint">
        Text items use their family's size, font and colour unless they set their own (in the
        workshop, under the text). A family with no font uses the body text's font. Items of a
        removed family fall back to body text.
      </p>
      {styles.map((st) => (
        <details className="group" key={st.id}>
          <summary>{st.name}</summary>
          <div className="group-body">
            <Field label="Name">
              <input value={st.name} onChange={(e) => edit(st.id, { name: e.target.value })} />
            </Field>
            <NumberField label="Default size (px)" value={st.size} onChange={(px) => edit(st.id, { size: Math.max(1, px) })} />
            <Select
              label="Default font"
              value={st.font || ""}
              options={[["", st.id === "body" ? "Site font" : "Body text's font"], ...fontOptions]}
              onChange={(font) => edit(st.id, { font })}
            />
            <Select
              label="Default colour"
              value={String(st.colour)}
              options={palette}
              onChange={(v) => edit(st.id, { colour: Number(v) })}
            />
            <Select label="Tag" value={st.tag} options={TEXT_TAGS.map((t) => [t, t])} onChange={(tag) => edit(st.id, { tag })} />
            {st.id !== "body" && (
              <button type="button" onClick={() => remove(st.id)}>
                Remove family
              </button>
            )}
          </div>
        </details>
      ))}
      {hidden.length > 0 && (
        <div className="row">
          <span className="hint">Removed:</span>
          {hidden.map((x) => (
            <button key={x.id} type="button" onClick={() => edit(x.id, { removed: false })}>
              Restore {x.name}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <input placeholder="New family name, e.g. Quote" value={name} onChange={(e) => setName(e.target.value)} />
        <Select label="Tag" value={newTag} options={TEXT_TAGS.map((t) => [t, t])} onChange={setNewTag} />
        <button type="button" onClick={add}>
          Add a text family
        </button>
      </div>
    </>
  );
}

// Hover sequence for buttons. Each group is a step of the sequence; every
// number is a variable, stored per item in fx.
function EffectFields({ fx = {}, site, onChange }) {
  const palette = paletteOptions(site);
  const set = (key) => (v) => onChange({ [key]: v });
  const num = (key) => (v) => onChange({ [key]: Math.max(0, v) });
  const colours = [["0", "White"], ...palette];
  return (
    <>
      <fieldset className="axis">
        <legend>Button: shake</legend>
        <Check label="Shake once on hover" checked={fx.shake} onChange={set("shake")} />
        {fx.shake && (
          <>
            <NumberField label="Shake duration (ms)" value={fx.shakeMs ?? 600} onChange={num("shakeMs")} />
            <NumberField label="Shake strength (%)" value={fx.shakeAmount ?? 100} onChange={num("shakeAmount")} />
          </>
        )}
      </fieldset>
      <fieldset className="axis">
        <legend>Button: flash</legend>
        <Check label="Flash the picture" checked={fx.flash} onChange={set("flash")} />
        {fx.flash && (
          <>
            <NumberField label="Flash duration (ms)" value={fx.flashMs ?? 300} onChange={num("flashMs")} />
            <Select
              label="Flash colour"
              value={String(fx.flashColour ?? 0)}
              options={colours}
              onChange={(n) => onChange({ flashColour: Number(n) })}
            />
            <NumberField label="Flash strength (% opacity)" value={fx.flashStrength ?? 95} onChange={num("flashStrength")} />
          </>
        )}
      </fieldset>
      <fieldset className="axis">
        <legend>Button: moving band (shine)</legend>
        <Check label="Moving band across the button" checked={fx.shine} onChange={set("shine")} />
        {fx.shine && (
          <>
            <NumberField
              label="Band starts after (ms from hover, 0 = at once)"
              value={fx.shineDelayMs ?? 0}
              onChange={num("shineDelayMs")}
            />
            <NumberField label="Band speed: time to cross (ms)" value={fx.shineMs ?? 700} onChange={num("shineMs")} />
            <NumberField label="Band width (% of the button)" value={fx.shineWidth ?? 70} onChange={num("shineWidth")} />
            <Select
              label="Band colour"
              value={String(fx.shineColour ?? 4)}
              options={palette}
              onChange={(n) => onChange({ shineColour: Number(n) })}
            />
            <NumberField label="Band slant (degrees)" value={fx.shineSlant ?? 18} onChange={num("shineSlant")} />
          </>
        )}
      </fieldset>
      <fieldset className="axis">
        <legend>Click</legend>
        <Check
          label="Colour flash on click (when there is a link or card)"
          checked={fx.clickFlash}
          onChange={set("clickFlash")}
        />
        <p className="hint">
          Colour for the click flash is the first card's flash colour. On a touch screen a button with no
          link acts as hover on a tap; another tap, a tap elsewhere, or scrolling ends it.
          A button with a link follows the link on the first tap.
        </p>
      </fieldset>
    </>
  );
}

// A collapsible section of the workshop. Searching opens every group.
function Group({ title, open = false, children }) {
  return (
    <details className="group" open={open}>
      <summary>{title}</summary>
      <div className="group-body">{children}</div>
    </details>
  );
}

// One file to copy or download, with its text in a read-only box.
function ExportFile({ name, file = name, text, edited, copy }) {
  return (
    <>
      <div className="row">
        {edited && <span className="badge">edited</span>}
        <button onClick={() => copy(text, name)}>Copy {name}</button>
        <button onClick={() => download(file, text)}>Download {file}</button>
      </div>
      <textarea readOnly rows={6} value={text} onFocus={(e) => e.target.select()} />
    </>
  );
}

// Adds a tab by name. Its file is the lower-case name with dashes.
function NewTab({ onAdd }) {
  const [name, setName] = useState("");
  const add = () => {
    if (!name.trim()) return;
    onAdd(name);
    setName("");
  };
  return (
    <div className="row">
      <input
        value={name}
        placeholder="Tab name, e.g. Projects"
        aria-label="New tab name"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
      />
      <button onClick={add} disabled={!pageSlug(name) || !name.trim()}>
        + Add tab
      </button>
    </div>
  );
}

export function Editor({
  site,
  rootSite,
  onPreviewLoading,
  edited = { changed: {}, removed: [] },
  setRootSite,
  ownSettings,
  pagesApi,
  page,
  view,
  setSite,
  setPage,
  draft,
  onReset,
  onClose,
  selectedId,
  setSelectedId,
  selectedSectionId,
  setSelectedSectionId,
  phone,
  setPhone,
  dock,
  setDock,
  previewWidth,
  screenPreview,
  setScreenPreview,
  setPreviewWidth,
}) {
  const [tab, setTab] = useState("page");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(-1);
  const rootRef = useRef(null);
  const [status, setStatus] = useState("");
  const [copied, setCopied] = useState("");
  const [jsonText, setJsonText] = useState(null);
  const [jsonError, setJsonError] = useState("");

  const sections = page.sections || [];
  const sIdx = sections.findIndex((x) => x.id === selectedSectionId);
  const section = sIdx >= 0 ? sections[sIdx] : null;
  const sectionView = section
    ? view.sections.find((x) => x.id === section.id)
    : null;
  const iIdx = page.items.findIndex((i) => i.id === selectedId);
  const item = iIdx >= 0 ? page.items[iIdx] : null;
  const itemView = item ? view.items.find((i) => i.id === item.id) : null;
  const mobile = { ...DEFAULT_MOBILE, ...(page.mobile || {}) };
  // The component list: the desktop order, or the phone order in phone mode.
  const listItems = phone ? orderedItems(page.items, page.mobile?.itemOrder) : page.items;
  const listIdx = listItems.findIndex((i) => i.id === selectedId);

  // Edits go to the base page, or to the phone overrides in Phone mode.
  const writeOverride = (kind, id, values) =>
    setPage((p) => {
      const m = { ...DEFAULT_MOBILE, ...(p.mobile || {}) };
      return {
        ...p,
        mobile: {
          ...m,
          [kind]: { ...m[kind], [id]: { ...m[kind][id], ...values } },
        },
      };
    });
  // A component added on phones only is edited directly; the others get phone overrides.
  const writeItem = (id, values) =>
    phone && !page.items.find((i) => i.id === id)?.phoneOnly
      ? writeOverride("items", id, values)
      : setPage((p) => ({
          ...p,
          items: p.items.map((i) => (i.id === id ? { ...i, ...values } : i)),
        }));
  const writeSection = (id, values) =>
    phone
      ? writeOverride("sections", id, values)
      : setPage((p) => ({
          ...p,
          sections: (p.sections || []).map((s) =>
            s.id === id ? { ...s, ...values } : s,
          ),
        }));
  const writeCanvas = (values) =>
    phone
      ? setPage((p) => {
          const m = { ...DEFAULT_MOBILE, ...(p.mobile || {}) };
          return { ...p, mobile: { ...m, canvas: { ...m.canvas, ...values } } };
        })
      : setPage((p) => ({ ...p, canvas: { ...p.canvas, ...values } }));

  const patch = (values) => writeItem(item.id, values);
  const patchAxis = (axis, values) =>
    writeItem(item.id, { [axis]: { ...itemView[axis], ...values } });
  const patchSection = (values) => writeSection(section.id, values);
  const patchTexture = (values) =>
    patchSection({ texture: { ...sectionView.texture, ...values } });
  const patchOverlay = (values) =>
    patchSection({ overlay: { ...sectionView.overlay, ...values } });

  // Structure: sections and the order stay on the base page. A component added in phone mode
  // is phone-only; deleting a base component in phone mode hides it on phones.
  const add = (type) => {
    const created = { ...newItem(type, uid(type)), ...(phone ? { phoneOnly: true } : {}) };
    setPage((p) => ({ ...p, items: [...p.items, created] }));
    setSelectedId(created.id);
  };
  // The phone order: the list of component ids, written when a phone changes the order.
  const writePhoneOrder = (change) =>
    setPage((p) => ({
      ...p,
      mobile: {
        ...DEFAULT_MOBILE,
        ...(p.mobile || {}),
        itemOrder: change(orderedItems(p.items, p.mobile?.itemOrder).map((i) => i.id)),
      },
    }));
  const moveItem = (delta) => {
    if (phone)
      return writePhoneOrder((ids) => {
        const to = listIdx + delta;
        return to < 0 || to >= ids.length ? ids : moveIdx(ids, listIdx, to);
      });
    return setPage((p) => {
      const list = [...p.items];
      const to = iIdx + delta;
      if (to < 0 || to >= list.length) return p;
      [list[iIdx], list[to]] = [list[to], list[iIdx]];
      return { ...p, items: list };
    });
  };
  const duplicateItem = () => {
    const copy = { ...structuredClone(item), id: uid(item.type), ...(phone ? { phoneOnly: true } : {}) };
    if (phone) {
      // A copy made on a phone is phone-only, with no overrides of its own.
      setPage((p) => {
        const list = [...p.items];
        list.splice(iIdx + 1, 0, copy);
        const ids = orderedItems(p.items, p.mobile?.itemOrder).map((i) => i.id);
        ids.splice(ids.indexOf(item.id) + 1, 0, copy.id);
        return { ...p, items: list, mobile: { ...DEFAULT_MOBILE, ...(p.mobile || {}), itemOrder: ids } };
      });
      setSelectedId(copy.id);
      return;
    }
    setPage((p) => {
      const list = [...p.items];
      list.splice(iIdx + 1, 0, copy);
      // The copy keeps the original's phone overrides (its own copy of them).
      const phoneOver = p.mobile?.items?.[item.id];
      const mobile = phoneOver
        ? { ...DEFAULT_MOBILE, ...p.mobile, items: { ...(p.mobile?.items || {}), [copy.id]: structuredClone(phoneOver) } }
        : p.mobile;
      return { ...p, items: list, ...(mobile ? { mobile } : {}) };
    });
    setSelectedId(copy.id);
  };
  const removeItem = () => {
    if (phone && !item.phoneOnly) {
      if (!window.confirm(`Hide "${item.name || TYPE_LABEL[item.type]}" on phones? It stays on the desktop.`)) return;
      writeOverride("items", selectedId, { hidden: true });
      return;
    }
    if (!window.confirm(`Delete "${item.name || TYPE_LABEL[item.type]}"?`))
      return;
    setPage((p) => ({
      ...p,
      items: p.items.filter((i) => i.id !== selectedId),
    }));
    setSelectedId(null);
  };

  // Phone overrides: the fields changed on a phone, and a way to drop them all.
  const resetOverrides = (kind, id) => {
    if (!window.confirm("Reset all phone changes for this? The desktop version stays as it is.")) return;
    setPage((p) => {
      const m = p.mobile || {};
      const { [id]: _gone, ...rest } = m[kind] || {};
      return { ...p, mobile: { ...m, [kind]: rest } };
    });
  };

  // Copies made from another tab stay linked to their original.
  const copySource = (copyOf) => (copyOf ? pagesApi.pages[copyOf.tab] : undefined);
  const updateItemCopy = (item) => {
    const from = copySource(item.copyOf);
    const srcItem = from?.items.find((i) => i.id === item.copyOf.id);
    if (!srcItem) return;
    const srcPhone = from.mobile?.items?.[srcItem.id];
    setPage((p) => {
      const m = p.mobile || {};
      const phoneItems = { ...(m.items || {}) };
      if (item.copyOf.phone) {
        if (srcPhone) phoneItems[item.id] = structuredClone(srcPhone);
        else delete phoneItems[item.id];
      }
      return {
        ...p,
        items: p.items.map((i) =>
          i.id === item.id
            ? { ...structuredClone(srcItem), id: i.id, parent: i.parent, copyOf: i.copyOf }
            : i,
        ),
        mobile: item.copyOf.phone ? { ...m, items: phoneItems } : m,
      };
    });
  };
  const updateOverlayCopy = (sec) => {
    const from = copySource(sec.copyOf);
    const srcSec = from?.sections?.find((s) => s.id === sec.copyOf.id);
    if (!srcSec) return;
    const kids = from.items.filter((i) => i.parent === srcSec.id);
    const phone = !!sec.copyOf.phone;
    setPage((p) => {
      const m = p.mobile || {};
      const linked = new Map(
        p.items.filter((i) => i.parent === sec.id && i.copyOf).map((i) => [i.copyOf.id, i]),
      );
      const newKids = kids.map((k) => ({
        ...structuredClone(k),
        id: linked.get(k.id)?.id ?? uid(k.type),
        parent: sec.id,
        copyOf: { tab: sec.copyOf.tab, id: k.id, phone },
      }));
      const phoneItems = { ...(m.items || {}) };
      const phoneSecs = { ...(m.sections || {}) };
      if (phone) {
        newKids.forEach((k) => {
          const o = from.mobile?.items?.[k.copyOf.id];
          if (o) phoneItems[k.id] = structuredClone(o);
          else delete phoneItems[k.id];
        });
        const ps = from.mobile?.sections?.[srcSec.id];
        if (ps) phoneSecs[sec.id] = structuredClone(ps);
        else delete phoneSecs[sec.id];
      }
      return {
        ...p,
        sections: (p.sections || []).map((s) =>
          s.id === sec.id ? { ...structuredClone(srcSec), id: sec.id, copyOf: sec.copyOf } : s,
        ),
        // Items the user added to the copy stay; linked ones are refreshed.
        items: [...p.items.filter((i) => !(i.parent === sec.id && i.copyOf)), ...newKids],
        mobile: phone ? { ...m, items: phoneItems, sections: phoneSecs } : m,
      };
    });
  };

  // Drag and drop reorders lists (sections and items here; cards and fonts below).
  const moveIn = (key, from, to) =>
    setPage((p) => ({ ...p, [key]: moveIdx(p[key] || [], from, to) }));
  // Top and bottom bands keep their slots on the page (slideBands); their items move with them.
  const reorderSections = (from, to) =>
    setPage((p) => {
      const list = p.sections || [];
      return { ...p, sections: slideBands(list, moveIdx(list, from, to)) };
    });
  const sectionRow = useReorder((from, to) => reorderSections(from, to), !phone);
  const itemRow = useReorder(
    (from, to) => (phone ? writePhoneOrder((ids) => moveIdx(ids, from, to)) : moveIn("items", from, to)),
    true,
  );

  const [newPlace, setNewPlace] = useState("top"); // where the next section goes
  // where: "top" | "bottom" | "content" | "fixed" (a screen overlay).
  const addSection = (where) => {
    const bottom = Math.max(
      0,
      ...sections
        .filter((x) => isBand(x) && !isContent(x) && x.anchor !== "bottom")
        .map((x) => x.start + x.height),
    );
    const id = uid("section");
    const created =
      where === "content"
        ? newSection("content", id, 0)
        : where === "fixed"
          ? newSection("fixed", id)
          : where === "bottom"
            ? { ...newSection("band", id, 0), anchor: "bottom" }
            : newSection("band", id, bottom);
    setPage((p) => ({ ...p, sections: [...(p.sections || []), created] }));
    setSelectedSectionId(created.id);
  };
  const moveSection = (delta) => {
    const to = sIdx + delta;
    if (to < 0 || to >= sections.length) return;
    reorderSections(sIdx, to);
  };
  // The copy gets copies of the items inside the section, and their phone overrides.
  const duplicateSection = () => {
    const copy = {
      ...structuredClone(section),
      id: uid("section"),
      start: isContent(section) ? 0 : isBand(section) ? section.start + section.height : 0,
    };
    const kids = page.items.filter((i) => i.parent === section.id);
    const kidIds = Object.fromEntries(kids.map((k) => [k.id, uid(k.type)]));
    const newKids = kids.map((k) => ({ ...structuredClone(k), id: kidIds[k.id], parent: copy.id }));
    setPage((p) => {
      const list = [...(p.sections || [])];
      list.splice(sIdx + 1, 0, copy);
      const m = p.mobile;
      let mobile = m;
      if (m) {
        const items = { ...(m.items || {}) };
        kids.forEach((k) => {
          if (m.items?.[k.id]) items[kidIds[k.id]] = structuredClone(m.items[k.id]);
        });
        const sectionsOver = { ...(m.sections || {}) };
        if (m.sections?.[section.id]) sectionsOver[copy.id] = structuredClone(m.sections[section.id]);
        // Phone order: each copy goes right after the item it copies.
        let itemOrder = m.itemOrder;
        if (itemOrder?.length) {
          itemOrder = [...itemOrder];
          kids.forEach((k) => {
            const at = itemOrder.indexOf(k.id);
            if (at >= 0) itemOrder.splice(at + 1, 0, kidIds[k.id]);
          });
        }
        mobile = { ...m, items, sections: sectionsOver, ...(itemOrder ? { itemOrder } : {}) };
      }
      return {
        ...p,
        sections: list,
        items: [...p.items, ...newKids],
        ...(mobile ? { mobile } : {}),
      };
    });
    setSelectedSectionId(copy.id);
  };
  // Mirrors the items in the section left to right. On phones it changes the phone placement only.
  const flipSection = () => {
    for (const kid of page.items.filter((i) => i.parent === section.id)) {
      const eff = phone ? { ...kid, ...(page.mobile?.items?.[kid.id] || {}) } : kid;
      writeItem(kid.id, mirrorPlacement(eff));
    }
  };
  const removeSection = () => {
    if (
      !window.confirm(
        `Delete "${section.name || "this section"}"? Items inside it move to the page.`,
      )
    )
      return;
    setPage((p) => {
      const { [section.id]: _s, ...sectionOverrides } =
        p.mobile?.sections || {};
      return {
        ...p,
        sections: (p.sections || []).filter((x) => x.id !== section.id),
        items: p.items.map((i) =>
          i.parent === section.id ? { ...i, parent: "" } : i,
        ),
        mobile: p.mobile
          ? { ...p.mobile, sections: sectionOverrides }
          : p.mobile,
      };
    });
    setSelectedSectionId(null);
  };

  // Clicking the selected item or section again closes its panel.
  const toggleItem = (id) => setSelectedId((cur) => (cur === id ? null : id));
  const toggleSection = (id) =>
    setSelectedSectionId((cur) => (cur === id ? null : id));

  const addColour = () =>
    setSite((s) => ({ ...s, palette: [...s.palette, "#808080"] }));
  const dropColour = (n) => {
    if (site.palette.length <= 1) return;
    if (
      !window.confirm(
        `Remove colour ${n + 1}? Anything using it switches to colour 1.`,
      )
    )
      return;
    const next = removeColour(site, page, n + 1);
    setSite(() => next.site);
    setPage(() => next.page);
  };
  const setColour = (n, hex) =>
    setSite((s) => ({
      ...s,
      palette: s.palette.map((c, i) => (i === n ? hex : c)),
    }));
  const setRole = (role, n) =>
    setSite((s) => ({ ...s, roles: { ...s.roles, [role]: n } }));
  const sizes = { ...DEFAULT_TEXT, ...(site.text || {}) };
  const fontRow = useReorder((from, to) =>
    setSite((s) => ({ ...s, fonts: moveIdx(s.fonts, from, to) })),
  );
  const setFont = (i, values) =>
    setSite((s) => ({
      ...s,
      fonts: s.fonts.map((f, n) => (n === i ? { ...f, ...values } : f)),
    }));
  const dropFont = (i) =>
    setSite((s) => ({ ...s, fonts: s.fonts.filter((_, n) => n !== i) }));
  const addFont = () =>
    setSite((s) => {
      let id = "font";
      for (let n = 1; s.fonts.some((f) => f.id === id); n++) id = `font-${n + 1}`;
      return { ...s, fonts: [...s.fonts, { id, name: "New font", family: "sans-serif", file: "" }] };
    });
  const setSize = (key, px) =>
    setSite((s) => ({ ...s, text: { ...sizes, [key]: px } }));

  const applyPhoneJson = () => {
    try {
      const parsed = JSON.parse(jsonText ?? "");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error("Expected an object.");
      setPage((p) => ({ ...p, mobile: { ...DEFAULT_MOBILE, ...parsed } }));
      setJsonText(null);
      setJsonError("");
    } catch (e) {
      setJsonError(`Not applied: ${e.message}`);
    }
  };
  const clearPhone = () => {
    if (
      !window.confirm(
        "Remove all phone overrides? The desktop layout stays as it is.",
      )
    )
      return;
    setPage((p) => ({
      ...p,
      mobile: { ...DEFAULT_MOBILE, breakpoint: mobile.breakpoint },
    }));
    setJsonText(null);
  };

  const siteText = JSON.stringify(rootSite, null, 2) + "\n";
  // A tab's page file has no phone overrides; they are in phone.json.
  const pageFile = (id) => {
    const { mobile: _phone, ...rest } = pagesApi.pages[id];
    return JSON.stringify(rest, null, 2) + "\n";
  };
  const exportTabs = pagesApi.active === "main" ? ["main"] : ["main", pagesApi.active];
  const phoneText =
    JSON.stringify(
      Object.fromEntries(
        pagesApi.tabs.map((id) => [id, { ...DEFAULT_MOBILE, ...(pagesApi.pages[id].mobile || {}) }]),
      ),
      null,
      2,
    ) + "\n";
  const editedNames = [
    ...Object.entries(edited.changed)
      .filter(([, on]) => on)
      .map(([name]) => name),
  ];
  const mobileText = JSON.stringify(mobile, null, 2) + "\n";
  const copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${label} copied.`);
    } catch {
      setCopied(
        "Copy blocked by the browser. Select the text and copy it manually.",
      );
    }
  };

  // Search hides the fields that don't match, then any group left empty.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const q = query.trim().toLowerCase();
    let visible = 0;
    root.querySelectorAll(".field, .check").forEach((el) => {
      const text = el.matches(".field")
        ? el.querySelector(":scope > span")?.textContent || ""
        : el.textContent;
      el.hidden = !!q && !text.toLowerCase().includes(q);
      if (!el.hidden) visible++;
    });
    root.querySelectorAll("details.group").forEach((d) => {
      if (q) d.open = true;
    });
    root.querySelectorAll("fieldset.axis, .details, .advanced, details.group").forEach((g) => {
      const kids = g.querySelectorAll(".field, .check");
      g.hidden = !!q && (kids.length === 0 || [...kids].every((k) => k.hidden));
    });
    root.querySelectorAll(".panel h4").forEach((h) => (h.hidden = !!q));
    setShown(q ? visible : -1);
  });

  // Look of the workshop panel (site-wide): font, text and background colour.
  const ui = { ...DEFAULT_UI, ...(rootSite.ui || {}) };
  const rootHex = (n) => (n ? rootSite.palette[n - 1] : undefined);
  const rootFont = (id) => {
    const f = (rootSite.fonts || []).find((x) => x.id === id);
    return f ? fontFamily(f) : undefined;
  };
  const workshopVars = {};
  if (rootFont(ui.workshop.font)) workshopVars["--ws-font"] = rootFont(ui.workshop.font);
  if (rootHex(ui.workshop.text)) workshopVars["--ws-text"] = rootHex(ui.workshop.text);
  if (rootHex(ui.workshop.background)) workshopVars["--ws-bg"] = rootHex(ui.workshop.background);
  // Site-wide settings in rootSite.ui: changed here, saved to site.json.
  const setUi = (group, values) =>
    setRootSite((r) => ({
      ...r,
      ui: {
        ...DEFAULT_UI,
        ...(r.ui || {}),
        [group]: { ...DEFAULT_UI[group], ...(r.ui?.[group] || {}), ...values },
      },
    }));
  const rootColourOptions = [["0", "Default"], ...paletteOptions(rootSite)];
  const rootFontOptions = [["", "Site font"], ...(rootSite.fonts || []).map((f) => [f.id, f.name || f.id])];

  const parentOptions = [
    ["", "Page"],
    ...sections.map((s) => [
      s.id,
      `${s.name || "Section"}${isBand(s) ? "" : " (screen overlay)"}`,
    ]),
  ];

  return (
    <aside
      className={`editor dock-${dock}`}
      aria-label="Workshop"
      ref={rootRef}
      style={workshopVars}
    >
      <header>
        <strong>Workshop</strong>
        {draft && <span className="badge">Unsaved draft</span>}
        <label className="screen-pick">
          <span>Preview as</span>
          <select
            value={String(screenPreview || 0)}
            onChange={(e) => setScreenPreview(Number(e.target.value))}
          >
            <option value="0">This window</option>
            <option value="1366">Laptop 1366</option>
            <option value="1920">Full HD 1920</option>
            <option value="2560">2K 2560</option>
            <option value="3840">4K 3840</option>
          </select>
        </label>
        <button
          className="dock-toggle"
          onClick={() => setDock(dock === "left" ? "right" : "left")}
          title="Move the workshop panel to the other side"
        >
          Dock {dock === "left" ? "right" : "left"}
        </button>
      </header>
      <div className="search">
        <input
          type="search"
          placeholder="Search options, e.g. size, colour, pan"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search options"
        />
        {query && (
          <span className="hint">
            {shown === 0
              ? "No options match on this tab."
              : `${shown} match${shown === 1 ? "" : "es"} on this tab`}
          </span>
        )}
      </div>
      <div className="seg" role="group" aria-label="Edit target">
        <button className={!phone ? "on" : ""} onClick={() => setPhone(false)}>
          Desktop
        </button>
        <button className={phone ? "on" : ""} onClick={() => setPhone(true)}>
          Phone
        </button>
      </div>
      <nav className="tabs">
        {[
          ["page", "Page"],
          ["general", "General"],
          ["pages", "Tabs"],
          ["phone", "Phone"],
          ["export", "Export"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "on" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "page" && (
        <div className="panel">
          {phone && (
            <p className="banner">
              Phone mode: changes apply only on phones (screens{" "}
              {mobile.breakpoint}px wide or less). Components you add here are
              only on phones, and deleting one hides it on phones. Sections and
              the order of sections stays locked here. Order components with the arrows or by dragging;
              it applies only on phones.
            </p>
          )}
          <div className="add-bar">
            {TYPES.map((t) => (
              <button key={t} onClick={() => add(t)}>
                + {TYPE_LABEL[t]}
              </button>
            ))}
            <select
              aria-label="Where the new section goes"
              value={newPlace}
              disabled={phone}
              onChange={(e) => setNewPlace(e.target.value)}
            >
              <option value="top">Stuck to the top</option>
              <option value="bottom">Stuck to the bottom</option>
              <option value="content">Content (stacks in order)</option>
            </select>
            <button disabled={phone} onClick={() => addSection(newPlace)}>
              + Section
            </button>
            <button disabled={phone} onClick={() => addSection("fixed")}>
              + Screen overlay
            </button>
          </div>
          <CopyFromTab
            pagesApi={pagesApi}
            page={page}
            setPage={setPage}
            setSelectedId={setSelectedId}
            setSelectedSectionId={setSelectedSectionId}
            disabled={phone}
          />

          <NumberField
            label="Page height (px) — grows to fit sections"
            value={view.canvas.height}
            onChange={(height) => writeCanvas({ height })}
          />
          <div className="axis-grid">
            <NumberField
              label="Design width (px)"
              value={view.canvas.designWidth ?? DEFAULT_DESIGN.designWidth}
              onChange={(designWidth) =>
                writeCanvas({ designWidth: Math.max(1, designWidth) })
              }
            />
            <NumberField
              label="Design height (px)"
              value={view.canvas.designHeight ?? DEFAULT_DESIGN.designHeight}
              onChange={(designHeight) =>
                writeCanvas({ designHeight: Math.max(1, designHeight) })
              }
            />
          </div>
          <p className="hint">
            Items with Shrink on scale down when the screen is smaller than
            these sizes.
          </p>

          <h4>Sections</h4>
          <ul className="items">
            {sections.map((x, n) => (
              <li
                key={x.id}
                {...sectionRow(n).row}
                className={sectionRow(n).dragging ? "dragging" : undefined}
              >
                <span className="grip" {...sectionRow(n).handle}>
                  ⋮⋮
                </span>
                <button
                  className={x.id === selectedSectionId ? "on" : ""}
                  onClick={() => toggleSection(x.id)}
                >
                  {n + 1}. {x.name || "Section"}{" "}
                  <small>
                    {isContent(x)
                      ? `content · ${x.height}px tall`
                      : isBand(x)
                      ? `${x.anchor === "bottom" ? "bottom" : "top"} · ${x.start}px · ${x.height}px`
                      : "screen overlay"}
                  </small>
                </button>
              </li>
            ))}
          </ul>

          {section && sectionView && (
            <div className="details" key={section.id}>
              <CopyNote
                copyOf={section.copyOf}
                title={copySource(section.copyOf)?.title || section.copyOf?.tab}
                available={!!copySource(section.copyOf)}
                disabled={phone}
                onRefresh={() => updateOverlayCopy(section)}
              />
              <OverrideNote
                overrides={page.mobile?.sections?.[section.id]}
                canReset={phone}
                onReset={() => resetOverrides("sections", section.id)}
              />
              <div className="row between">
                <strong>{section.name || "Section"}</strong>
                <button onClick={() => setSelectedSectionId(null)}>
                  Close ×
                </button>
              </div>
              <Field label="Name (for you)">
                <input
                  value={section.name}
                  onChange={(e) => patchSection({ name: e.target.value })}
                />
              </Field>
              {phone && (
                <Check
                  label="Hide this section on phones (its components too)"
                  checked={!!sectionView.hidden}
                  onChange={(hidden) => patchSection({ hidden })}
                />
              )}
              <div className="row">
                <button
                  disabled={phone || sIdx === 0}
                  onClick={() => moveSection(-1)}
                >
                  ↑ Up
                </button>
                <button
                  disabled={phone || sIdx === sections.length - 1}
                  onClick={() => moveSection(1)}
                >
                  ↓ Down
                </button>
                <button disabled={phone} onClick={duplicateSection}>
                  Duplicate
                </button>
                <button
                  disabled={!page.items.some((i) => i.parent === section.id)}
                  title="Mirror the items in this section left to right"
                  onClick={flipSection}
                >
                  Flip sides
                </button>
                <button
                  className="danger"
                  disabled={phone}
                  onClick={removeSection}
                >
                  Delete
                </button>
              </div>

              {!phone && isBand(section) && (
                <Select
                  label="Placement"
                  value={isContent(section) ? "content" : sectionView.anchor || "top"}
                  options={[
                    ["top", "Stuck to the top"],
                    ["bottom", "Stuck to the bottom"],
                    ["content", "Content (stacks in order, after the top sections)"],
                  ]}
                  onChange={(v) =>
                    patchSection(
                      v === "content"
                        ? { kind: "content", start: 0 }
                        : { kind: "band", anchor: v, start: 0 },
                    )
                  }
                />
              )}
              {/* Content sections have the same look as the others: background, texture, overlay. */}
              {isBand(section) ? (
                <>
                  <div className="axis-grid">
                    <NumberField
                      label={
                        isContent(section)
                          ? "Gap after the section above (px)"
                          : sectionView.anchor === "bottom"
                          ? "Distance from bottom (px)"
                          : "Start height from top (px)"
                      }
                      value={sectionView.start}
                      onChange={(start) =>
                        patchSection({ start: Math.max(0, start) })
                      }
                    />
                    <NumberField
                      label="Height (px)"
                      value={sectionView.height}
                      onChange={(height) =>
                        patchSection({ height: Math.max(1, height) })
                      }
                    />
                  </div>
                  <Select
                    label="Background colour"
                    value={String(sectionView.background)}
                    options={paletteOptions(site)}
                    onChange={(n) => patchSection({ background: Number(n) })}
                  />
                  <fieldset className="axis">
                    <legend>Texture (tiled)</legend>
                    <FilePath
                      label="File (in public/images/, extension optional)"
                      value={sectionView.texture.file}
                      type="image"
                      placeholder="0/texture"
                      onChange={(file) => patchTexture({ file })}
                    />
                    <NumberField
                      label="Tile size (px wide)"
                      value={sectionView.texture.size}
                      onChange={(size) =>
                        patchTexture({ size: Math.max(1, size) })
                      }
                    />
                    <NumberField
                      label="Offset X (px)"
                      value={sectionView.texture.offsetX}
                      onChange={(offsetX) => patchTexture({ offsetX })}
                    />
                    <PanControl
                      axis="X"
                      pan={sectionView.texture.scrollX}
                      speed={sectionView.texture.speedX}
                      onChange={patchTexture}
                    />
                    <NumberField
                      label="Offset Y (px)"
                      value={sectionView.texture.offsetY}
                      onChange={(offsetY) => patchTexture({ offsetY })}
                    />
                    <PanControl
                      axis="Y"
                      pan={sectionView.texture.scrollY}
                      speed={sectionView.texture.speedY}
                      onChange={patchTexture}
                    />
                    <NumberField
                      label="Rotation (degrees)"
                      value={sectionView.texture.rotate}
                      onChange={(rotate) => patchTexture({ rotate })}
                    />
                  </fieldset>
                  <fieldset className="axis">
                    <legend>Overlay tint</legend>
                    <Select
                      label="Overlay colour"
                      value={String(sectionView.overlay.colour)}
                      options={paletteOptions(site)}
                      onChange={(n) => patchOverlay({ colour: Number(n) })}
                    />
                    <NumberField
                      label="Overlay opacity (%)"
                      value={sectionView.overlay.opacity}
                      onChange={(opacity) =>
                        patchOverlay({
                          opacity: Math.min(100, Math.max(0, opacity)),
                        })
                      }
                    />
                  </fieldset>
                </>
              ) : (
                <p className="hint">
                  A screen overlay is always the size of the screen and stays in
                  place while you scroll. Put items in it with their Parent
                  setting.
                </p>
              )}
            </div>
          )}

          <h4>Items</h4>
          {(() => {
            // Items are grouped under their section. Nothing selected: every group is open.
            // Otherwise only the group of the selected section (or of the selected item) is.
            const focus = selectedSectionId ?? (item ? item.parent || "" : null);
            const sectionIds = new Set(sections.map((x) => x.id));
            const groups = [
              { key: "", title: "Page" },
              ...sections.map((x) => ({ key: x.id, title: x.name || "Section" })),
            ].map((g) => ({
              ...g,
              rows: listItems
                .map((it, n) => ({ it, n }))
                .filter(({ it }) => (sectionIds.has(it.parent || "") ? it.parent : "") === g.key)
                .filter(({ it }) => phone || !it.phoneOnly),
            }));
            return (
              <ul className="items">
                {groups.map((g) => {
                  const open = focus === null || g.key === focus;
                  return (
                    <React.Fragment key={g.key || "page"}>
                      <li className="item-group">
                        <button
                          className={g.key === (focus ?? "") && focus !== null ? "on" : ""}
                          onClick={() => (g.key ? toggleSection(g.key) : setSelectedSectionId(null))}
                        >
                          {g.title}{" "}
                          <small>
                            {g.rows.length} {g.rows.length === 1 ? "item" : "items"}
                            {open ? "" : " · closed"}
                          </small>
                        </button>
                      </li>
                      {open &&
                        g.rows.map(({ it, n }) => (
                          <li
                            key={it.id}
                            {...itemRow(n).row}
                            className={itemRow(n).dragging ? "dragging in-group" : "in-group"}
                          >
                            <span className="grip" {...itemRow(n).handle}>
                              ⋮⋮
                            </span>
                            <button
                              className={it.id === selectedId ? "on" : ""}
                              onClick={() => toggleItem(it.id)}
                            >
                              {n + 1}. {it.name || TYPE_LABEL[it.type]}{" "}
                              <small>
                                {it.type}
                                {Object.keys(page.mobile?.items?.[it.id] || {}).length ? " · phone changes" : ""}
                                {it.phoneOnly ? " · phone only" : ""}
                              </small>
                            </button>
                          </li>
                        ))}
                    </React.Fragment>
                  );
                })}
              </ul>
            );
          })()}
          {!item && (
            <p className="hint">
              Select an item on the page or in this list to edit it.
            </p>
          )}

          {item && itemView && (
            <div className="details" key={item.id}>
              <CopyNote
                copyOf={item.copyOf}
                title={copySource(item.copyOf)?.title || item.copyOf?.tab}
                available={!!copySource(item.copyOf)}
                disabled={phone}
                onRefresh={() => updateItemCopy(item)}
              />
              <OverrideNote
                overrides={page.mobile?.items?.[item.id]}
                canReset={phone}
                onReset={() => resetOverrides("items", item.id)}
              />
              <div className="row between">
                <strong>{item.name || TYPE_LABEL[item.type]}</strong>
                <button onClick={() => setSelectedId(null)}>Close ×</button>
              </div>
              <Field label="Name (for you)">
                <input
                  value={item.name}
                  onChange={(e) => patch({ name: e.target.value })}
                />
              </Field>
              <Select
                label="Parent (positions are measured from it)"
                value={itemView.parent || ""}
                options={parentOptions}
                onChange={(parent) => patch({ parent })}
              />
              <div className="row">
                <button
                  disabled={listIdx <= 0}
                  onClick={() => moveItem(-1)}
                >
                  ↑ Up
                </button>
                <button
                  disabled={listIdx < 0 || listIdx === listItems.length - 1}
                  onClick={() => moveItem(1)}
                >
                  ↓ Down
                </button>
                <button onClick={duplicateItem}>
                  Duplicate
                </button>
                <button className="danger" onClick={removeItem}>
                  {phone && !item.phoneOnly ? "Hide on phones" : "Delete"}
                </button>
              </div>

              {phone && (
                <Check
                  label="Hide on phones (not rendered at all there)"
                  checked={!!itemView.hidden}
                  onChange={(hidden) => patch({ hidden })}
                />
              )}
              {item.type === "text" && (
                <TextEditor
                  item={itemView}
                  onChange={patch}
                  setStatus={setStatus}
                  fonts={site.fonts || []}
                  styles={textStyles(site)}
                  palette={paletteOptions(site)}
                />
              )}
              {status && <p className="hint warn">{status}</p>}
              {(item.type === "image" ||
                item.type === "gif" ||
                item.type === "button") && (
                <>
                  <FilePath
                    label="File (in public/images/, extension optional)"
                    value={itemView.file}
                    type={item.type === "gif" ? "gif" : "image"}
                    placeholder="0/profile"
                    onChange={(file) => patch({ file })}
                  />
                  <Field label="Description (alt text)">
                    <input
                      value={itemView.alt}
                      onChange={(e) => patch({ alt: e.target.value })}
                    />
                  </Field>
                  <Select
                    label="Fit"
                    value={itemView.fit}
                    options={[
                      ["contain", "Contain"],
                      ["cover", "Cover"],
                      ["fill", "Fill"],
                    ]}
                    onChange={(fit) => patch({ fit })}
                  />
                  {itemView.h?.anchor === "stretch" && (
                    <Check
                      label="Tile sideways when pinned left and right (keeps its height, instead of stretching)"
                      checked={!!itemView.tileX}
                      onChange={(tileX) => patch({ tileX })}
                    />
                  )}
                  <Select
                    label="Colour when there is no picture (plain square)"
                    value={String(itemView.emptyColour || 0)}
                    options={[["0", "Light grey"], ...paletteOptions(site)]}
                    onChange={(n) => patch({ emptyColour: Number(n) })}
                  />
                </>
              )}
              {item.type === "video" && (
                <>
                  <FilePath
                    label="File (in public/images/, extension optional)"
                    value={itemView.file}
                    type="video"
                    placeholder="0/clip"
                    onChange={(file) => patch({ file })}
                  />
                  <FilePath
                    label="Poster image (optional)"
                    value={itemView.poster}
                    type="image"
                    placeholder="0/poster"
                    onChange={(poster) => patch({ poster })}
                  />
                  {[
                    ["controls", "Show controls"],
                    ["loop", "Loop"],
                    ["autoplay", "Autoplay (muted)"],
                    ["mute", "Always muted (cannot be unmuted)"],
                  ].map(([key, label]) => (
                    <label className="check" key={key}>
                      <input
                        type="checkbox"
                        checked={!!itemView[key]}
                        onChange={(e) => patch({ [key]: e.target.checked })}
                      />
                      {label}
                    </label>
                  ))}
                  <LinkFields
                    value={itemView.link || DEFAULT_LINK}
                    sections={sections}
                    pages={pagesApi.tabs.map((id) => [id, pagesApi.pages[id].title || id])}
                    onChange={(link) => patch({ link })}
                  />
                  <p className="hint">A linked video has no controls: clicking it follows the link.</p>
                </>
              )}

              {item.type === "animated" && (
                <>
                  <FilePath
                    label="Image (tiled in the square, extension optional)"
                    value={itemView.file}
                    type="image"
                    placeholder="0/pattern"
                    onChange={(file) => patch({ file })}
                  />
                  <NumberField
                    label="Tile size (px, square)"
                    value={itemView.tile}
                    onChange={(tile) => patch({ tile: Math.max(1, tile) })}
                  />
                  <NumberField
                    label="Offset X (px)"
                    value={itemView.offsetX}
                    onChange={(offsetX) => patch({ offsetX })}
                  />
                  <PanControl
                    axis="X"
                    pan={itemView.scrollX}
                    speed={itemView.speedX}
                    onChange={patch}
                  />
                  <NumberField
                    label="Offset Y (px)"
                    value={itemView.offsetY}
                    onChange={(offsetY) => patch({ offsetY })}
                  />
                  <PanControl
                    axis="Y"
                    pan={itemView.scrollY}
                    speed={itemView.speedY}
                    onChange={patch}
                  />
                  <NumberField
                    label="Texture rotation (degrees)"
                    value={itemView.textureRotate}
                    onChange={(textureRotate) => patch({ textureRotate })}
                  />
                  <fieldset className="axis">
                    <legend>Repeat (off = one tile only)</legend>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!!itemView.repeatX}
                        onChange={(e) => patch({ repeatX: e.target.checked })}
                      />
                      Repeat along X
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!!itemView.repeatY}
                        onChange={(e) => patch({ repeatY: e.target.checked })}
                      />
                      Repeat along Y
                    </label>
                  </fieldset>
                </>
              )}

              {(item.type === "image" || item.type === "gif" || item.type === "video") && (
                <Check
                  label="Click to show full screen"
                  checked={opensFullScreen(itemView)}
                  onChange={(fullscreen) => patch({ fullscreen })}
                />
              )}
              {item.type === "video" && (
                <>
                  <Check
                    label="Play only while hovered"
                    checked={itemView.hoverOnly}
                    onChange={(hoverOnly) => patch({ hoverOnly })}
                  />
                  {itemView.hoverOnly && (
                    <FilePath
                      label="Thumbnail (shown until hovered, optional)"
                      value={itemView.thumbnail}
                      type="image"
                      placeholder="0/thumb"
                      onChange={(thumbnail) => patch({ thumbnail })}
                    />
                  )}
                </>
              )}
              {item.type === "gif" && (
                <>
                  <Check
                    label="Play only while hovered"
                    checked={itemView.hoverOnly}
                    onChange={(hoverOnly) => patch({ hoverOnly })}
                  />
                  {itemView.hoverOnly && (
                    <FilePath
                      label="Thumbnail (shown until hovered, optional)"
                      value={itemView.thumbnail}
                      type="image"
                      placeholder="0/thumb"
                      onChange={(thumbnail) => patch({ thumbnail })}
                    />
                  )}
                  <Check
                    label="Make it a button (flash, shine, card, then play)"
                    checked={itemView.button}
                    onChange={(button) => patch({ button })}
                  />
                </>
              )}
              {(item.type === "button" ||
                (item.type === "gif" && itemView.button)) && (
                <>
                  <LinkFields
                    value={itemView.link || DEFAULT_LINK}
                    sections={sections}
                    pages={pagesApi.tabs.map((id) => [id, pagesApi.pages[id].title || id])}
                    onChange={(link) => patch({ link })}
                  />
                  <Group title="Hover effects">
                  <EffectFields
                    fx={itemView.fx}
                    site={site}
                    onChange={(fx) => patch({ fx: { ...itemView.fx, ...fx } })}
                  />
                  </Group>
                  <Group title="Y hover GIF (PC)">
                    <Check
                      label="Play a GIF while the mouse is at this button's height"
                      checked={!!itemView.yHover?.on}
                      onChange={(on) => patch({ yHover: { ...(itemView.yHover || {}), on } })}
                    />
                    {itemView.yHover?.on && (
                      <>
                        <FilePath
                          label="Animation while the mouse is in the button's height (MP4 or WebM fastest; WebP, PNG or GIF)"
                          value={itemView.yHover.open}
                          type="anim"
                          placeholder="0/hover"
                          onChange={(open) => patch({ yHover: { ...itemView.yHover, open } })}
                        />
                        <FilePath
                          label="Last frame (PNG) shown when the opening animation ends (optional; needed in Firefox and Safari)"
                          value={itemView.yHover.openStill}
                          type="image"
                          placeholder="0/hover-end"
                          onChange={(openStill) => patch({ yHover: { ...itemView.yHover, openStill } })}
                        />
                        <FilePath
                          label="Closing animation, played once when the mouse leaves (optional; same formats)"
                          value={itemView.yHover.close}
                          type="anim"
                          placeholder="0/close"
                          onChange={(close) => patch({ yHover: { ...itemView.yHover, close } })}
                        />
                        <FilePath
                          label="Last frame (PNG) shown when the closing animation ends (optional; needed in Firefox and Safari)"
                          value={itemView.yHover.closeStill}
                          type="image"
                          placeholder="0/close-end"
                          onChange={(closeStill) => patch({ yHover: { ...itemView.yHover, closeStill } })}
                        />
                        <Select
                          label="Fit"
                          value={itemView.yHover.mode || "stretch"}
                          options={[
                            ["stretch", "Stretch to the button"],
                            ["mask", "Mask to the button (crop to fill)"],
                          ]}
                          onChange={(mode) => patch({ yHover: { ...itemView.yHover, mode } })}
                        />
                        <Check
                          label="Turn off on phones"
                          checked={!!itemView.yHover.noPhones}
                          onChange={(noPhones) => patch({ yHover: { ...itemView.yHover, noPhones } })}
                        />
                      </>
                    )}
                  </Group>
                  <Group title="Cards over the button">
                    <CardsFields
                      fx={itemView.fx}
                      palette={paletteOptions(site)}
                      onChange={(fx) => patch({ fx: { ...itemView.fx, ...fx } })}
                    />
                  </Group>
                </>
              )}

              {(item.type === "image" || item.type === "video" || item.type === "button" || item.type === "gif") && (
                <CornerFields value={item.radius} onChange={(radius) => patch({ radius })} />
              )}
              {(item.type === "image" || item.type === "video" || (item.type === "gif" && !item.button)) && (
                <Group title="Caption">
                  <Field label="Caption (optional, shown with the picture)">
                    <textarea
                      rows={2}
                      value={itemView.caption || ""}
                      onChange={(e) => patch({ caption: e.target.value })}
                    />
                  </Field>
                  <Select
                    label="Caption position"
                    value={itemView.captionPosition || "below"}
                    options={[
                      ["below", "Below the picture"],
                      ["above", "Above the picture"],
                      ["over", "Over the bottom of the picture"],
                    ]}
                    onChange={(captionPosition) => patch({ captionPosition })}
                  />
                  <Select
                    label="Caption colour"
                    value={String(itemView.captionColour ?? "")}
                    options={[["", "Automatic (text colour; white over the picture)"], ...paletteOptions(site)]}
                    onChange={(n) => patch({ captionColour: n === "" ? "" : Number(n) })}
                  />
                  <NumberField
                    label="Caption size (px)"
                    value={itemView.captionSize ?? 14}
                    onChange={(captionSize) => patch({ captionSize })}
                  />
                </Group>
              )}
              {item.type === "image" && (
                <details className="group">
                  <summary>Panning (moves the picture inside its frame)</summary>
                      <p className="hint">
                        Pan moves the picture inside its frame, keeping its shape (no tiling). While
                        panning, Fit is not used.
                      </p>
                      <PanControl
                        axis="X"
                        pan={itemView.scrollX}
                        speed={itemView.speedX}
                        onChange={patch}
                      />
                      {itemView.scrollX && (
                        <Check
                          label="Repeat endlessly on X (no edges)"
                          checked={!!itemView.loopX}
                          onChange={(loopX) => patch({ loopX })}
                        />
                      )}
                      <PanControl
                        axis="Y"
                        pan={itemView.scrollY}
                        speed={itemView.speedY}
                        onChange={patch}
                      />
                      {itemView.scrollY && (
                        <Check
                          label="Repeat endlessly on Y (no edges)"
                          checked={!!itemView.loopY}
                          onChange={(loopY) => patch({ loopY })}
                        />
                      )}
                      <NumberField
                        label="Offset X (px)"
                        value={itemView.offsetX}
                        onChange={(offsetX) => patch({ offsetX })}
                      />
                      <NumberField
                        label="Offset Y (px)"
                        value={itemView.offsetY}
                        onChange={(offsetY) => patch({ offsetY })}
                      />
                      <NumberField
                        label="Room to move (% bigger than the frame)"
                        value={itemView.room ?? 20}
                        onChange={(room) => patch({ room: Math.max(0, room) })}
                      />
                </details>
              )}

              <fieldset className="axis">
                <legend>Scale with the screen</legend>
                {item.type === "text" ? (
                  <>
                    <Check
                      label="Auto size: follow the screen width"
                      checked={!!itemView.shrink?.on}
                      onChange={(on) =>
                        patch({
                          shrink: {
                            axis: "x",
                            mode: "both",
                            ...itemView.shrink,
                            on,
                          },
                        })
                      }
                    />
                    {itemView.shrink?.on && (
                      <Select
                        label="Size changes"
                        value={itemView.shrink.mode || (itemView.shrink.grow === false ? "down" : "both")}
                        options={[
                          ["both", "Grow and shrink"],
                          ["down", "Only shrink (never bigger than the design)"],
                          ["up", "Only grow (never smaller than the design)"],
                        ]}
                        onChange={(mode) => patch({ shrink: { ...itemView.shrink, mode } })}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <Check
                      label="Scale down on smaller screens"
                      checked={!!itemView.shrink?.on}
                      onChange={(on) =>
                        patch({ shrink: { ...itemView.shrink, on } })
                      }
                    />
                    {itemView.shrink?.on && (
                      <Select
                        label="Fit to"
                        value={itemView.shrink.axis || "x"}
                        options={[
                          ["x", "Fit width"],
                          ["y", "Fit height"],
                          ["both", "Fit both"],
                        ]}
                        onChange={(axis) =>
                          patch({ shrink: { ...itemView.shrink, axis } })
                        }
                      />
                    )}
                  </>
                )}
              </fieldset>

              <AxisFields
                title="Horizontal constraint"
                axisValue={itemView.h}
                labels={HORIZONTAL}
                onChange={(v) => patchAxis("h", v)}
              />
              <AxisFields
                title="Vertical constraint"
                axisValue={itemView.v}
                labels={VERTICAL}
                onChange={(v) => patchAxis("v", v)}
              />

              <details className="advanced">
                <summary>Advanced: pivot &amp; rotation</summary>
                <fieldset className="axis">
                  <legend>Pivot & rotation</legend>
                  <div className="pivot">
                    {PIVOTS.map(([x, y]) => (
                      <button
                        key={`${x}-${y}`}
                        className={
                          itemView.pivot[0] === x && itemView.pivot[1] === y
                            ? "on"
                            : ""
                        }
                        onClick={() => patch({ pivot: [x, y] })}
                        title={`Pivot ${x}% ${y}%`}
                      >
                        ·
                      </button>
                    ))}
                  </div>
                  <NumberField
                    label="Pivot X (% of item)"
                    value={itemView.pivot[0]}
                    onChange={(x) => patch({ pivot: [x, itemView.pivot[1]] })}
                  />
                  <NumberField
                    label="Pivot Y (% of item)"
                    value={itemView.pivot[1]}
                    onChange={(y) => patch({ pivot: [itemView.pivot[0], y] })}
                  />
                  <NumberField
                    label="Rotation (degrees)"
                    value={itemView.rotate}
                    onChange={(rotate) => patch({ rotate })}
                  />
                  <Select
                    label="Box behind the item (palette colour)"
                    value={String(itemView.boxColour || 0)}
                    options={[["0", "No box"], ...paletteOptions(site)]}
                    onChange={(n) => patch({ boxColour: Number(n) })}
                  />
                  {Number(itemView.boxColour) > 0 && (item.type === "image" || item.type === "gif" || item.type === "video") && (
                    <>
                      <NumberField
                        label="Level of detail (points around the outline)"
                        value={itemView.boxDetail ?? 8}
                        onChange={(boxDetail) => patch({ boxDetail: Math.min(40, Math.max(4, Math.round(boxDetail))) })}
                      />
                      <NumberField
                        label="Outline offset (px: how far the points sit from the picture, - pulls in)"
                        value={itemView.boxGrow ?? 0}
                        onChange={(boxGrow) => patch({ boxGrow })}
                      />
                      <NumberField
                        label="Horizontal offset (px, added to the outline offset)"
                        value={itemView.boxOffsetX ?? itemView.boxPadding ?? 0}
                        onChange={(boxOffsetX) => patch({ boxOffsetX })}
                      />
                      <NumberField
                        label="Vertical offset (px, added to the outline offset)"
                        value={itemView.boxOffsetY ?? itemView.boxPadding ?? 0}
                        onChange={(boxOffsetY) => patch({ boxOffsetY })}
                      />
                      {item.type !== "video" && (
                        <Check
                          label="Outline from transparency (points around the opaque pixels)"
                          checked={!!itemView.boxFromAlpha}
                          onChange={(boxFromAlpha) => patch({ boxFromAlpha })}
                        />
                      )}
                      <Check
                        label="Rotate the outline"
                        checked={!!itemView.boxRotate}
                        onChange={(boxRotate) => patch({ boxRotate })}
                      />
                      <Check
                        label="Wiggle the outline (its points move)"
                        checked={itemView.boxWiggle ?? !!itemView.boxRotate}
                        onChange={(boxWiggle) => patch({ boxWiggle })}
                      />
                      <Check
                        label="Point noise: each point sits a little off its place"
                        checked={!!itemView.boxNoise}
                        onChange={(boxNoise) => patch({ boxNoise })}
                      />
                      <NumberField
                        label="Max movement (px from its place; rotation uses the same number in degrees)"
                        value={itemView.boxMaxMove ?? 4}
                        onChange={(boxMaxMove) => patch({ boxMaxMove: Math.max(0, boxMaxMove) })}
                      />
                    </>
                  )}
                  {(item.type === "image" || item.type === "gif") && (
                    <Check
                      label="Render behind other elements"
                      checked={!!itemView.background}
                      onChange={(background) => patch({ background })}
                    />
                  )}
                </fieldset>
              </details>
            </div>
          )}
        </div>
      )}

      {tab === "general" && (
        <div className="panel">
          <p className="hint">
            {ownSettings
              ? "These settings belong to this tab only."
              : "These are the main tab's settings. Tabs that use the defaults follow them."}{" "}
            Change a tab's settings on the Tabs tab.
          </p>
          <Group title="Loading screen (site-wide, shown whenever a file of the main page is not loaded yet)">
          <Check
            label="Show a loading screen on the first visit"
            checked={!!ui.loading.on}
            onChange={(on) => setUi("loading", { on })}
          />
          <Field label="Loading text">
            <input
              value={ui.loading.text || ""}
              onChange={(e) => setUi("loading", { text: e.target.value })}
            />
          </Field>
          <div className="check">
            <button type="button" onClick={() => onPreviewLoading && onPreviewLoading()}>
              Show the loading screen now (test)
            </button>
          </div>
          <Select
            label="Font"
            value={ui.loading.font || ""}
            options={rootFontOptions}
            onChange={(font) => setUi("loading", { font })}
          />
          <NumberField
            label="Text size (px)"
            value={ui.loading.textSize}
            onChange={(textSize) => setUi("loading", { textSize })}
          />
          <Select
            label="Text colour"
            value={String(ui.loading.textColour)}
            options={rootColourOptions}
            onChange={(n) => setUi("loading", { textColour: Number(n) })}
          />
          <Select
            label="Background colour"
            value={String(ui.loading.background)}
            options={rootColourOptions}
            onChange={(n) => setUi("loading", { background: Number(n) })}
          />
          <Select
            label="Progress bar fill colour"
            value={String(ui.loading.barColour)}
            options={rootColourOptions}
            onChange={(n) => setUi("loading", { barColour: Number(n) })}
          />
          <FilePath
            label="Looping animation (MP4 or WebM fastest; WebP, PNG or GIF)"
            value={ui.loading.gif}
            type="anim"
            placeholder="0/loading"
            onChange={(gif) => setUi("loading", { gif })}
          />
          <NumberField
            label="GIF size (px)"
            value={ui.loading.gifSize}
            onChange={(gifSize) => setUi("loading", { gifSize })}
          />
          <NumberField
            label="GIF position: left (% of the screen)"
            value={ui.loading.gifX}
            onChange={(gifX) => setUi("loading", { gifX })}
          />
          <NumberField
            label="GIF position: top (% of the screen)"
            value={ui.loading.gifY}
            onChange={(gifY) => setUi("loading", { gifY })}
          />
          <Check
            label="Show a skip button (opens the site at once)"
            checked={!!ui.loading.skip?.on}
            onChange={(on) => setUi("loading", { skip: { ...ui.loading.skip, on } })}
          />
          <Select
            label="Skip button font"
            value={ui.loading.skip?.font || ""}
            options={rootFontOptions}
            onChange={(font) => setUi("loading", { skip: { ...ui.loading.skip, font } })}
          />
          <Field label="Skip button text">
            <input
              value={ui.loading.skip?.text || ""}
              onChange={(e) => setUi("loading", { skip: { ...ui.loading.skip, text: e.target.value } })}
            />
          </Field>
          <Select
            label="Skip button text colour"
            value={String(ui.loading.skip?.textColour ?? 0)}
            options={rootColourOptions}
            onChange={(n) => setUi("loading", { skip: { ...ui.loading.skip, textColour: Number(n) } })}
          />
          <NumberField
            label="Skip button text size (px)"
            value={ui.loading.skip?.textSize ?? 18}
            onChange={(textSize) => setUi("loading", { skip: { ...ui.loading.skip, textSize } })}
          />
          <Select
            label="Skip button box highlight colour"
            value={String(ui.loading.skip?.boxColour ?? 0)}
            options={rootColourOptions}
            onChange={(n) => setUi("loading", { skip: { ...ui.loading.skip, boxColour: Number(n) } })}
          />
          </Group>
          <Group title="Tab bar (site-wide)">
          <NumberField
            label="Temporary slots for hidden tabs opened by a link"
            value={ui.tabs.maxTemporary}
            onChange={(v) => setUi("tabs", { maxTemporary: Math.max(0, Math.floor(v)) })}
          />
          <Select
            label="Font"
            value={ui.tabs.font || ""}
            options={rootFontOptions}
            onChange={(font) => setUi("tabs", { font })}
          />
          <Select
            label="Text colour"
            value={String(ui.tabs.text)}
            options={rootColourOptions}
            onChange={(n) => setUi("tabs", { text: Number(n) })}
          />
          <Select
            label="Background colour"
            value={String(ui.tabs.background)}
            options={rootColourOptions}
            onChange={(n) => setUi("tabs", { background: Number(n) })}
          />
          <Select
            label="Open tab colour"
            value={String(ui.tabs.active)}
            options={rootColourOptions}
            onChange={(n) => setUi("tabs", { active: Number(n) })}
          />
          <Check
            label="Slide between tabs on a PC (the new page slides in over the old one)"
            checked={ui.tabs.slide !== false}
            onChange={(slide) => setUi("tabs", { slide })}
          />
          <Check
            label="Slide between tabs on phones"
            checked={ui.tabs.slidePhone === true}
            onChange={(slidePhone) => setUi("tabs", { slidePhone })}
          />

          </Group>
          <Group title="Workshop look (site-wide)">
          <Select
            label="Font"
            value={ui.workshop.font || ""}
            options={rootFontOptions}
            onChange={(font) => setUi("workshop", { font })}
          />
          <Select
            label="Text colour"
            value={String(ui.workshop.text)}
            options={rootColourOptions}
            onChange={(n) => setUi("workshop", { text: Number(n) })}
          />
          <Select
            label="Background colour"
            value={String(ui.workshop.background)}
            options={rootColourOptions}
            onChange={(n) => setUi("workshop", { background: Number(n) })}
          />

          </Group>
          <Group title="Workshop button (bottom corner)">
          <Select
            label="Text colour"
            value={String(ui.toggle.text)}
            options={rootColourOptions}
            onChange={(n) => setUi("toggle", { text: Number(n) })}
          />
          <Select
            label="Background colour"
            value={String(ui.toggle.background)}
            options={rootColourOptions}
            onChange={(n) => setUi("toggle", { background: Number(n) })}
          />
          <Select
            label="Font"
            value={ui.toggle.font || ""}
            options={rootFontOptions}
            onChange={(font) => setUi("toggle", { font })}
          />
          <Check
            label="Hide the button on phones (while the workshop is closed)"
            checked={ui.toggle.hidePhone}
            onChange={(hidePhone) => setUi("toggle", { hidePhone })}
          />
          </Group>
          <Group title="Text families (default size, font and colour for each)">
          <TextFamiliesFields site={site} setSite={setSite} palette={paletteOptions(site)} />
          </Group>
          <Group title="Buttons: two presses (site-wide)">
          <p className="hint">
            With two presses, the first press on a button opens its card and the second press
            clicks it (follows its link, flashes). Hover does not open the card on that device.
          </p>
          <Check
            label="Two presses on touch screens"
            checked={ui.buttons.touch}
            onChange={(touch) => setUi("buttons", { touch })}
          />
          <Check
            label="Two presses on PC (mouse)"
            checked={ui.buttons.pc}
            onChange={(pc) => setUi("buttons", { pc })}
          />
          <Check
            label="On phones, a button goes into hover when it rises above the middle of the screen (the next tap clicks it)"
            checked={!!ui.buttons.phone}
            onChange={(phone) => setUi("buttons", { phone })}
          />
          </Group>
          <Group title="Hint for a second press (round badge under the button)">
          <Check
            label="Show the hint while a card waits for its second press"
            checked={ui.hint.on}
            onChange={(on) => setUi("hint", { on })}
          />
          <Select
            label="Arrow points (when there is no picture or message)"
            value={ui.hint.side || "right"}
            options={[
              ["right", "Right"],
              ["left", "Left"],
            ]}
            onChange={(side) => setUi("hint", { side })}
          />
          <NumberField
            label="Distance below the centre of the button (px)"
            value={ui.hint.distance ?? 12}
            onChange={(v) => setUi("hint", { distance: Math.max(0, Math.round(v)) })}
          />
          <Select
            label="Font"
            value={ui.hint.font || ""}
            options={rootFontOptions}
            onChange={(font) => setUi("hint", { font })}
          />
          <Select
            label="Background colour (no picture)"
            value={String(ui.hint.background ?? 0)}
            options={rootColourOptions}
            onChange={(n) => setUi("hint", { background: Number(n) })}
          />
          <Select
            label="Text colour (no picture)"
            value={String(ui.hint.text ?? 0)}
            options={rootColourOptions}
            onChange={(n) => setUi("hint", { text: Number(n) })}
          />
          <FilePath
            label="Round picture (optional)"
            value={ui.hint.image || ""}
            type="image"
            placeholder="0/hint"
            onChange={(image) => setUi("hint", { image })}
          />
          <Field label="Message (used when there is no picture; empty = an arrow)">
            <input value={ui.hint.message || ""} onChange={(e) => setUi("hint", { message: e.target.value })} />
          </Field>
          </Group>
          <Group title="Palette">
          <p className="hint">
            Edit a hex value and the whole page updates. Add or remove colours;
            roles and sections keep their colours when a colour is removed.
          </p>
          {site.palette.map((c, i) => (
            <div className="swatch" key={i}>
              <span className="num-label">{i + 1}</span>
              <input
                type="color"
                value={c}
                onChange={(e) => setColour(i, e.target.value)}
                aria-label={`Colour ${i + 1}`}
              />
              <HexField value={c} onValid={(hex) => setColour(i, hex)} />
              <button
                className="danger"
                disabled={site.palette.length <= 1}
                onClick={() => dropColour(i)}
                aria-label={`Remove colour ${i + 1}`}
                title="Remove colour"
              >
                ×
              </button>
            </div>
          ))}
          <div className="row">
            <button onClick={addColour}>+ Add colour</button>
          </div>

          </Group>
          <Group title="Fonts (for text items, chosen on each text item)">
          <p className="hint">
            A font is a CSS font family, such as <code>Georgia, serif</code>. Or name a
            file in <code>public/fonts/</code>: WOFF2, WOFF, TrueType (<code>.ttf</code>) or OpenType (<code>.otf</code>), for example <code>Display.ttf</code>
            and it is loaded from there. Removing a font makes text that used it fall back
            to the site font.
          </p>
          {site.fonts.map((f, i) => (
            <div
              className={`font-row ${fontRow(i).dragging ? "dragging" : ""}`}
              key={f.id}
              {...fontRow(i).row}
            >
              <span className="grip" {...fontRow(i).handle}>
                ⋮⋮
              </span>
              <input
                value={f.name}
                aria-label={`Font ${i + 1} name`}
                placeholder="Name"
                onChange={(e) => setFont(i, { name: e.target.value })}
              />
              <input
                value={f.family}
                aria-label={`Font ${i + 1} family`}
                placeholder="CSS family, e.g. Georgia, serif"
                onChange={(e) => setFont(i, { family: e.target.value })}
              />
              <input
                value={f.file || ""}
                aria-label={`Font ${i + 1} file`}
                placeholder="or file in public/fonts (.woff2, .ttf, .otf)"
                onChange={(e) => setFont(i, { file: e.target.value })}
              />
              <button className="danger" onClick={() => dropFont(i)} aria-label={`Remove font ${i + 1}`} title="Remove font">
                ×
              </button>
            </div>
          ))}
          <div className="row">
            <button onClick={addFont}>+ Add font</button>
          </div>

          </Group>
          <Group title="Scrolling">
          <NumberField
            label="Texture panning smoothing (ms, 0 = instant)"
            value={rootSite.scroll?.panSmoothMs ?? 240}
            onChange={(ms) =>
              setRootSite((r) => ({ ...r, scroll: { ...(r.scroll || {}), panSmoothMs: Math.max(0, ms) } }))
            }
          />
          <p className="hint">
            How long the panning textures take to catch up with a scroll. Applies to the whole
            site, every tab.
          </p>

          </Group>
          <Group title="Roles">
          {ROLES.map((role) => (
            <Select
              key={role}
              label={role[0].toUpperCase() + role.slice(1)}
              value={String(site.roles?.[role] ?? 1)}
              options={paletteOptions(site)}
              onChange={(n) => setRole(role, Number(n))}
            />
          ))}
          </Group>
        </div>
      )}

      {tab === "pages" && (
        <div className="panel">
          <p className="hint">
            Each tab is its own page, with its own items and sections. The first tab is
            shown first in the bar at the top of the site. Each tab is a file: the main
            tab is <code>main.json</code>, and a tab named Projects is{" "}
            <code>projects.json</code> in <code>src/config/pages/</code>.
          </p>
          <ul className="page-list">
            {pagesApi.tabs.map((id, i, all) => (
              <li key={id} className={id === pagesApi.active ? "on" : ""}>
                <button
                  className="page-pick"
                  onClick={() => pagesApi.go(id)}
                  aria-current={id === pagesApi.active ? "true" : undefined}
                >
                  {pagesApi.pages[id].title || id}
                </button>
                <span className="hint">
                  {id}.json{pagesApi.pages[id].showInBar === false ? " · hidden" : ""}
                </span>
                <button onClick={() => pagesApi.move(id, -1)} disabled={i === 0} aria-label="Move tab left">
                  ↑
                </button>
                <button
                  onClick={() => pagesApi.move(id, 1)}
                  disabled={i === all.length - 1}
                  aria-label="Move tab right"
                >
                  ↓
                </button>
                {id !== "main" && (
                  <button className="danger" onClick={() => pagesApi.remove(id)} aria-label="Delete tab">
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
          <Field label="Name of the open tab">
            <input
              value={page.title || ""}
              onChange={(e) => pagesApi.rename(page.id, e.target.value)}
            />
          </Field>
          <Check
            label="Show in the tab bar"
            checked={page.showInBar !== false}
            onChange={(on) => pagesApi.setFlags(page.id, { showInBar: on })}
          />
          <Check
            label="Once opened, keep it in the bar for that browser"
            checked={!!page.keepWhenOpened}
            onChange={(on) => pagesApi.setFlags(page.id, { keepWhenOpened: on })}
          />
          <p className="hint">
            A tab hidden from the bar can still be opened by a link or a button. Opened that
            way, it takes a temporary slot at the end of the bar (the number of slots is set on
            the General tab; the oldest drops out). With "keep it" ticked, it stays in the bar
            for that visitor's browser instead.
          </p>
          {page.id !== "main" && (
            <Check
              label="Use the main tab's general settings (palette, roles, text sizes, fonts)"
              checked={!ownSettings}
              onChange={(on) => pagesApi.setUseDefaults(page.id, on)}
            />
          )}
          {ownSettings && (
            <p className="hint">
              This tab has its own general settings. Edit them on the General tab. Untick
              the box above to go back to the main tab's settings.
            </p>
          )}
          <h4>New tab</h4>
          <NewTab onAdd={pagesApi.add} />
        </div>
      )}

      {tab === "phone" && (
        <div className="panel">
          <p className="hint">
            Phone overrides apply only on phones. Use the <b>Phone</b> switch at
            the top and edit on the Page tab: those edits are saved here. You
            can also edit the JSON by hand.
          </p>
          <NumberField
            label="Breakpoint (phone width in px, or less)"
            value={mobile.breakpoint}
            onChange={(b) =>
              setPage((p) => ({
                ...p,
                mobile: {
                  ...DEFAULT_MOBILE,
                  ...(p.mobile || {}),
                  breakpoint: Math.max(200, b),
                },
              }))
            }
          />
          <Select
            label="Phone preview width (px)"
            value={String(previewWidth)}
            options={[
              ["320", "320 (small phone)"],
              ["360", "360"],
              ["390", "390 (design)"],
              ["430", "430 (large phone)"],
            ]}
            onChange={(v) => setPreviewWidth(Number(v))}
          />
          <p className="hint">
            The preview is shown at this width, so you can check how items
            shrink. The real phone width is used on actual phones.
          </p>
          <div className="paste-guide">
            <p className="hint">
              <b>Saving phone overrides:</b> one file for every tab,{" "}
              <code>src/config/phone.json</code>. It has an entry per tab, named by the tab's
              id. Download it, or copy it, and replace the file. This tab's box below shows only
              the current tab's entry.
            </p>
            <div className="row">
              <button onClick={() => copy(phoneText, "phone.json")}>Copy phone.json</button>
              <button onClick={() => download("phone.json", phoneText)}>Download phone.json</button>
            </div>
          </div>
          <Field label="Phone overrides (JSON)">
            <textarea
              rows={14}
              value={jsonText ?? JSON.stringify(mobile, null, 2)}
              onChange={(e) => {
                setJsonText(e.target.value);
                setJsonError("");
              }}
            />
          </Field>
          {jsonError && <p className="hint warn">{jsonError}</p>}
          <div className="row">
            <button onClick={applyPhoneJson} disabled={jsonText === null}>
              Apply JSON
            </button>
            <button
              onClick={() => setJsonText(null)}
              disabled={jsonText === null}
            >
              Discard edits
            </button>
            <button className="danger" onClick={clearPhone}>
              Clear all phone overrides…
            </button>
          </div>
        </div>
      )}

      {tab === "export" && (
        <div className="panel">
          <p className="hint">
            Copy each file and paste it over the matching file in GitHub, then commit. The
            site settings go in <code>src/config/site.json</code>, each tab in{" "}
            <code>src/config/pages/&lt;tab&gt;.json</code>, and all phone overrides in{" "}
            <code>src/config/phone.json</code>.
          </p>
          {editedNames.length ? (
            <p className="hint warn">Edited since the saved config: {editedNames.join(", ")}</p>
          ) : (
            <p className="hint">Nothing is edited yet.</p>
          )}
          {edited.removed.length > 0 && (
            <p className="hint warn">
              Deleted tabs (remove these files from GitHub): {edited.removed.join(", ")}
            </p>
          )}
          <ExportFile name="site.json" text={siteText} edited={edited.changed["site.json"]} copy={copy} />
          {exportTabs.map((id) => (
            <ExportFile
              key={id}
              name={`${id}.json`}
              text={pageFile(id)}
              edited={edited.changed[`${id}.json`]}
              copy={copy}
            />
          ))}
          <ExportFile name="phone.json" text={phoneText} edited={edited.changed["phone.json"]} copy={copy} />
          <p className="hint">
            Icon: put one image in <code>public/icon/</code>, named <code>icon.png</code> (or
            <code>.svg</code>, <code>.ico</code>, <code>.jpg</code>, <code>.webp</code>). Fonts:
            files go in <code>public/fonts/</code>.
          </p>
          {copied && <p className="hint">{copied}</p>}
        </div>
      )}

      <footer>
        <button className="danger" onClick={onReset}>
          Reset to saved config…
        </button>
        <button onClick={onClose}>Close</button>
      </footer>
    </aside>
  );
}
