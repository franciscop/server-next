const ENTITIES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const SELFCLOSE = new Set(
  "area,base,br,col,embed,hr,img,input,link,meta,source,track,wbr".split(","),
);

// React names that are another word in HTML. The rest only differ in case, which
// browsers ignore
const ALT_NAMES = {
  acceptcharset: "accept-charset",
  classname: "class",
  htmlfor: "for",
  httpequiv: "http-equiv",
  xlinkhref: "xlink:href",
  xmllang: "xml:lang",
  xmlnsxlink: "xmlns:xlink",
  xmlspace: "xml:space",
};

// The attributes of SVG written with dashes. Others keep their case, like viewBox
const DASHED = new Set(
  (
    "alignmentBaseline,baselineShift,clipPath,clipRule,colorInterpolation," +
    "colorInterpolationFilters,colorRendering,dominantBaseline,fillOpacity," +
    "fillRule,floodColor,floodOpacity,fontFamily,fontSize,fontSizeAdjust," +
    "fontStretch,fontStyle,fontVariant,fontWeight,imageRendering," +
    "letterSpacing,lightingColor,markerEnd,markerMid,markerStart,maskType," +
    "paintOrder,pointerEvents,shapeRendering,stopColor,stopOpacity," +
    "strokeDasharray,strokeDashoffset,strokeLinecap,strokeLinejoin," +
    "strokeMiterlimit,strokeOpacity,strokeWidth,textAnchor,textDecoration," +
    "textOverflow,textRendering,transformOrigin,unicodeBidi,vectorEffect," +
    "wordSpacing,writingMode"
  ).split(","),
);

const dashed = (name) =>
  name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const encode = (str = "") => {
  if (typeof str === "number") str = String(str);
  if (typeof str !== "string") return "";
  return str.replace(/[&<>"']/g, (tag) => ENTITIES[tag]);
};

// valid primitives only: null, undefined, false, true are all skipped
const isValidChild = (child) =>
  child != null && child !== false && child !== true;

// A `</style>` inside the CSS would close the element early and let whatever
// follows run as HTML. The content is never encoded, so this runs on every
// <style>, minified or not.
const escapeCss = (str) => str.replace(/<\/style>/gi, "<\\/style>");

const minifyCss = (str) => {
  // Quoted values are content, not formatting: the spaces and delimiters in
  // `content: ", "` have to survive. They're set aside while the rest is
  // squeezed, then put back. Comments go first and unconditionally, so one
  // written inside a string is stripped along with the rest.
  const quoted = [];
  return (
    str
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(
        /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g,
        (match) => `\0${quoted.push(match) - 1}\0`,
      )
      .replace(/\s+/g, " ")
      // `+` is left out on purpose for `calc(100% + 10px)`
      .replace(/\s*([{}:;,>~])\s*/g, "$1")
      .replace(/;}/g, "}")
      .replace(/\0(\d+)\0/g, (_, i) => quoted[i])
      .trim()
  );
};

// React element detection (safe for custom objects too)
const isReactElement = (val) =>
  val !== null && typeof val === "object" && "type" in val && "props" in val;

// Marker for raw (pre-escaped) content that bypasses HTML encoding
const RAW = Symbol("raw");
const raw = (str) => ({ [RAW]: String(str) });

const renderChild = (child) => {
  if (child == null || child === false || child === true) return "";

  if (Array.isArray(child)) {
    return child.map(renderChild).join("");
  }

  if (typeof child === "function") {
    const result = child();
    if (result == null || result === false || result === true) return "";
    if (typeof result === "string") return result;
    if (typeof result === "number") return String(result);
    return renderChild(result);
  }

  if (typeof child === "string") return encode(child);
  if (typeof child === "number") return String(child);

  if (typeof child === "object" && RAW in child) return child[RAW];

  if (isReactElement(child)) {
    return build(child.type, child.props || {})();
  }

  console.warn("Unknown child:", child);
  return "";
};

const build = (tag, { children, ...props } = {}) => {
  // Fragment. It is the registered React symbol, so a compiled React library
  // matches whether it imports Fragment or inlines Symbol.for("react.fragment")
  if (tag === Fragment) {
    return () => renderChild(children);
  }

  // function component
  if (typeof tag === "function") {
    return () => renderChild(tag({ children, ...props }));
  }

  // forwardRef-like objects
  if (
    typeof tag === "object" &&
    tag !== null &&
    typeof tag.render === "function"
  ) {
    return () => renderChild(tag.render({ children, ...props }, null));
  }

  // script: raw content (JS must not be HTML-encoded)
  if (tag === "script" && children != null) {
    const parts = Array.isArray(children) ? children : [children];
    const content = parts
      .filter(isValidChild)
      .map((c) =>
        typeof c === "string" ? c : typeof c === "number" ? String(c) : "",
      )
      .join("");
    children = raw(content);
  }

  // style: raw content, minified only when asked for with <style minify>
  if (tag === "style" && typeof children === "string") {
    children = raw(escapeCss(props?.minify ? minifyCss(children) : children));
  }

  // dangerouslySetInnerHTML
  if (props?.dangerouslySetInnerHTML) {
    children = raw(props.dangerouslySetInnerHTML.__html ?? "");
  }

  // normalize children
  const flatChildren = (Array.isArray(children) ? children.flat() : [children])
    .filter(isValidChild)
    .map(renderChild)
    .join("");

  // safety gate (prevents Symbol/unknown-type crash)
  if (!tag || typeof tag !== "string") {
    return () => flatChildren;
  }

  // attributes
  let attrStr = Object.entries(props || {})
    .filter(([k]) => k !== "dangerouslySetInnerHTML")
    // `minify` drives <style>, it isn't an HTML attribute
    .filter(([k]) => !(tag === "style" && k === "minify"))
    .filter(([k, v]) => !/on[A-Z]/.test(k) && typeof v !== "function")
    // `false`, `null` and `undefined` drop the attribute (as React does),
    // rather than rendering it empty
    .filter(([, v]) => v !== false && v != null)
    .map(([k, v]) => {
      const key =
        ALT_NAMES[k.toLowerCase()] || (DASHED.has(k) ? dashed(k) : encode(k));

      if (v === true) return key;

      if (k === "style" && v && typeof v === "object") {
        v = Object.entries(v)
          .filter(([, val]) => val != null)
          .map(([prop, val]) => {
            return `${dashed(prop)}:${val}`;
          })
          .join(";");
        if (!v) return null; // an empty style object adds nothing
      }

      const value =
        typeof v === "string" || typeof v === "number" ? encode(String(v)) : "";

      return `${key}="${value}"`;
    })
    .filter((attr) => attr !== null)
    .join(" ");

  if (attrStr) attrStr = ` ${attrStr}`;

  if (SELFCLOSE.has(tag)) {
    return () => `<${tag}${attrStr} />`;
  }

  const doctype = tag === "html" ? "<!DOCTYPE html>" : "";

  return () => `${doctype}<${tag}${attrStr}>${flatChildren}</${tag}>`;
};

const Fragment = Symbol.for("react.fragment");

// Every element is a thunk, and this flag is what says the string it returns
// is markup. Without it the server would have to guess from the string, and a
// route returning user input that happens to start with "<" would be served
// as a page instead of as text.
const jsx = (tag, props) => Object.assign(build(tag, props), { html: true });

export { jsx, jsx as jsxs, jsx as jsxDEV, Fragment };
