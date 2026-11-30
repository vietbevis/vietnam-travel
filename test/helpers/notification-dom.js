// Minimal DOM boundary for exercising the actual browser handlers against rendered Pug.
// Real layout/viewport/focus acceptance still runs in Chromium separately.
const parse5 = require('parse5');
const camel = value => value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
class Node {
  constructor(tagName, value = '') {
    this.tagName = tagName; this.value = value; this.children = []; this.attrs = {};
    this.dataset = {}; this.listeners = {}; this.hidden = false; this.disabled = false;
  }
  get textContent() { return this.value + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this.value = String(value); this.children = []; }
  append(...nodes) {
    for (const node of nodes) {
      if (node.tagName === '#fragment') this.append(...node.children);
      else { this.children.push(node); node.parent = this; }
    }
  }
  replaceChildren(...nodes) { this.children = []; this.value = ''; this.append(...nodes); }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
    if (name.startsWith('data-')) this.dataset[camel(name.slice(5))] = String(value);
    if (name === 'hidden' || name === 'disabled') this[name] = true;
  }
  getAttribute(name) { return this.attrs[name] ?? null; }
  matches(selector) {
    if (selector.includes(',')) return selector.split(',').some(part => this.matches(part.trim()));
    if (selector === 'button:not([disabled])') return this.tagName === 'button' && !this.disabled;
    const attribute = selector.match(/^\[([^\]]+)\]$/)?.[1];
    if (attribute?.startsWith('data-')) return Object.hasOwn(this.dataset, camel(attribute.slice(5)));
    if (attribute) return Object.hasOwn(this.attrs, attribute);
    return selector === this.tagName;
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  fire(type, event = {}) { for (const listener of this.listeners[type] || []) listener({ target: this, preventDefault() {}, ...event }); }
  focus() { this.focused = true; }
}
function documentFrom(html) {
  function build(source) {
    const node = new Node(source.tagName || source.nodeName, source.value || '');
    for (const attr of source.attrs || []) node.setAttribute(attr.name, attr.value);
    for (const child of source.childNodes || []) node.append(build(child));
    return node;
  }
  const document = build(parse5.parse(html));
  document.createElement = tag => new Node(tag);
  document.createDocumentFragment = () => new Node('#fragment');
  return document;
}
module.exports = { documentFrom, Node };
