/**
 * Tiny DOM helpers. Text is ALWAYS inserted with createTextNode / textContent, never
 * innerHTML, so no data (even malicious imported data) can inject markup or script.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_ATTR = /^(class|id|role|tabindex|type|for|value|min|max|step|href|scope|colspan|open|selected|disabled|title|name|viewBox|x|y|x1|x2|y1|y2|cx|cy|r|d|width|height|fill|stroke|stroke-width|stroke-dasharray|text-anchor|points|preserveAspectRatio|focusable|aria-[a-z]+|data-[a-z-]+)$/;

function apply(el, props) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (SAFE_ATTR.test(key)) {
      el.setAttribute(key, value === true ? '' : String(value));
    } else {
      throw new Error(`Attribute not allowed: ${key}`);
    }
  }
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  apply(el, props);
  append(el, children);
  return el;
}

export function svg(tag, props, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  apply(el, props);
  append(el, children);
  return el;
}
