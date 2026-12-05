import { parse } from "./vendor/parse5.js";

const ignoredElements = new Set([
  "audio", "base", "embed", "iframe", "img", "link", "object", "picture",
  "source", "style", "template", "track", "video",
]);
const dataAttributes = new Set([
  "action", "class", "content", "disabled", "id", "name", "property", "type", "value",
  "data-cart-item-id", "data-ddm-date", "data-id-product", "data-max-quantity", "data-product-card-wrapper",
]);

export function parseMerchantHtml(source) {
  // Build a detached data tree after filtering the parsed HTML. The browser never parses merchant event attributes.
  const fragment = document.createElement("template").content;
  function copy(parent, nodes) {
    for (const node of nodes) {
      if (node.nodeName === "#text") {
        parent.append(fragment.ownerDocument.createTextNode(node.value));
        continue;
      }
      const tag = node.tagName;
      if (node.namespaceURI !== "http://www.w3.org/1999/xhtml" || ignoredElements.has(tag)) continue;
      if (tag === "script" && !node.attrs.some(({ name, value }) =>
        name === "type" && /^application\/(?:ld\+)?json$/i.test(value))) continue;

      const element = fragment.ownerDocument.createElement(tag);
      for (const { name, value } of node.attrs) {
        if (dataAttributes.has(name) || (tag === "a" && name === "href" && /^(?:https:\/\/|\/(?![\\/]))/.test(value))) {
          element.setAttribute(name, value);
        }
      }
      copy(element, node.childNodes);
      parent.append(element);
    }
  }
  copy(fragment, parse(source).childNodes);
  return fragment;
}
