import {getLanguage, say} from './i18n.mjs';
import {loadMarkdownPreview} from './lazy.mjs';

const previewLimit = 128 * 1024;
const entryLimit = 100;
const fieldLimit = 1000;
const mapImageLimit = 512 * 1024;
const mapPreviewEdge = 1200;
const mapCoordinateLimit = 1e10;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function brief(text) {
  return text.length > fieldLimit ? text.slice(0, fieldLimit) + '…' : text;
}

function note(caption) {
  return element('p', caption, 'writing-reference-note');
}

function omitted() {
  return note(say('这里只显示部分内容。可在主编辑区查看全文。', 'This preview shows part of the file. Open it in the main editor to see the rest.'));
}

function sourcePreview(text, kind) {
  if (kind === 'PDF') return note(say('请在主编辑区查看 PDF。', 'Open the PDF in the main editor to view it.'));
  if (!text) return note(say('文件为空。', 'The file is empty.'));
  const content = element('div', undefined, 'writing-reference-content');
  content.dataset.userContent = '';
  content.append(element('pre', text.slice(0, previewLimit), 'writing-reference-text'));
  if (text.length > previewLimit) content.append(omitted());
  return content;
}

async function markdownPreview(text, path) {
  const {md, sanitize} = await loadMarkdownPreview();
  const content = element('div', undefined, 'writing-reference-content writing-reference-markdown');
  content.dataset.userContent = '';
  const fragment = sanitize(md.render(text, {path}), {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['img', 'svg', 'iframe', 'form', 'input', 'button', 'select', 'textarea', 'audio', 'video', 'object', 'embed', 'style'],
    FORBID_ATTR: ['href', 'src', 'srcset', 'style', 'contenteditable', 'tabindex', 'autofocus', 'id', 'name', 'data-workspace-image'],
  });
  content.append(fragment);
  return content;
}

function appendRelationships(content, group) {
  if (!group.edges.length) return;
  const list = element('ul');
  for (const edge of group.edges.slice(0, entryLimit)) {
    const sign = {none: '—', forward: '→', backward: '←', both: '↔'}[edge.direction] || '—';
    const from = brief(group.nodes[edge.from].title), to = brief(group.nodes[edge.to].title);
    const item = element('li', `${from} ${sign} ${to}`);
    if (edge.label) item.append(element('p', brief(edge.label)));
    list.append(item);
  }
  content.append(element('h3', say('连线', 'Connections')), list);
  if (group.edges.length > entryLimit) content.append(omitted());
}

async function outlinePreview(text) {
  const [{parseOutline}, {outlineRoots}] = await Promise.all([
    import('./outline.mjs'),
    import('./outline-tree.mjs'),
  ]);
  const value = parseOutline(text);
  const content = element('div', undefined, 'writing-reference-content writing-reference-outline');
  content.dataset.userContent = '';
  const roots = outlineRoots(value);
  if (roots.length) {
    const tree = element('ul');
    const todo = roots.slice().reverse().map(id => ({id, parent: tree, depth: 0}));
    let count = 0;
    while (todo.length && count < entryLimit) {
      const {id, parent, depth} = todo.pop();
      const node = value.nodes[id];
      const item = element('li', brief(node.title));
      if (node.summary) item.append(element('p', brief(node.summary)));
      parent.append(item);
      count++;
      if (!node.children.length) continue;
      // Keep deep hierarchies readable in a narrow pane.
      const list = depth < 5 ? element('ul') : parent;
      if (list !== parent) item.append(list);
      for (let i = node.children.length - 1; i >= 0; i--) {
        todo.push({id: node.children[i], parent: list, depth: depth + 1});
      }
    }
    content.append(element('h3', say('大纲', 'Outline')), tree);
    if (todo.length) content.append(omitted());
    appendRelationships(content, value);
  }
  const relations = value.relations;
  const nodes = relations ? Object.values(relations.nodes) : [];
  if (nodes.length) {
    const list = element('ul');
    for (const node of nodes.slice(0, entryLimit)) {
      const item = element('li', brief(node.title));
      if (node.summary) item.append(element('p', brief(node.summary)));
      list.append(item);
    }
    content.append(element('h3', say('关系图', 'Relationship graph')), list);
    if (nodes.length > entryLimit) content.append(omitted());
    appendRelationships(content, relations);
  }
  return content.childElementCount ? content : note(say('大纲暂无节点。', 'The outline has no nodes.'));
}

async function glossaryPreview(text) {
  const {parseGlossary} = await import('./glossary.mjs');
  const {entries} = parseGlossary(text);
  if (!entries.length) return note(say('术语库暂无词条。', 'The glossary has no entries.'));
  const content = element('div', undefined, 'writing-reference-content writing-reference-glossary');
  content.dataset.userContent = '';
  const list = element('dl');
  for (const {term, definition, aliases} of entries.slice(0, entryLimit)) {
    const description = element('dd');
    if (aliases.length) description.append(element('small', brief(aliases.join(' · '))));
    if (definition) description.append(element('p', brief(definition)));
    list.append(element('dt', term), description);
  }
  content.append(list);
  if (entries.length > entryLimit) content.append(omitted());
  return content;
}

async function mapPreview(text, _path, mapSettings) {
  const [{parseMap}, {mapBounds, mapSvg}, {planningDefaults}] = await Promise.all([
    import('./map.mjs'),
    import('./map-export.mjs'),
    import('./planning-config.mjs'),
  ]);
  const map = parseMap(text);
  const settings = mapSettings ?? planningDefaults.map;
  // The export repeats each embedded image and expands curved arrows. Bound their work before building the SVG.
  let imageChars = 0;
  for (const symbol of map.symbols) {
    if (symbol.type === 'image') imageChars += map.images[symbol.image].data.length;
    if (imageChars > mapImageLimit / 2) return sourcePreview(text, 'MAP');
  }
  const arrowPoints = map.arrows.reduce((length, arrow) => length + arrow.path.length, 0);
  if (arrowPoints > 1600 || Object.keys(map.cells).length > 3000) return sourcePreview(text, 'MAP');
  const bounds = mapBounds(map);
  if (Object.values(bounds).some(value => Math.abs(value) > mapCoordinateLimit)) return sourcePreview(text, 'MAP');
  const gridArea = (bounds.width / map.grid.size + 2) * (bounds.height / map.grid.size + 2);
  const input = gridArea > 1000 ? {...map, grid: {...map.grid, visible: false}} : map;
  const svg = mapSvg(input, map.palette === 'inherit' ? settings.palette : map.palette, settings);
  if (svg.length > mapImageLimit) return sourcePreview(text, 'MAP');
  const scale = Math.min(1, mapPreviewEdge / Math.max(bounds.width, bounds.height));
  const width = Math.max(1, Math.round(bounds.width * scale));
  const height = Math.max(1, Math.round(bounds.height * scale));
  const bounded = svg.replace(/^<svg ([^>]*?)width="[^"]+" height="[^"]+"/, (_, attrs) => (
    `<svg ${attrs}width="${width}" height="${height}"`
  ));
  const image = element('img', undefined, 'writing-reference-map');
  image.dataset.userContent = '';
  image.alt = map.name || say('地图', 'Map');
  image.style.maxWidth = '100%';
  image.style.height = 'auto';
  image.decoding = 'async';
  // SVG image mode is inert. A data URL keeps the reference self-contained without object-URL lifetime tracking.
  image.src = 'data:image/svg+xml,' + encodeURIComponent(bounded);
  await image.decode();
  return image;
}

const renderers = {MD: markdownPreview, OUTLINE: outlinePreview, GLY: glossaryPreview, MAP: mapPreview};

/** A passive copy of the document for the reference pane, independent of editor state. */
export function createWritingReference(root) {
  let current = null;

  function show(content, preserveScroll) {
    const top = preserveScroll ? root.scrollTop : 0;
    const left = preserveScroll ? root.scrollLeft : 0;
    root.replaceChildren(content);
    root.scrollTop = top;
    root.scrollLeft = left;
  }

  function clear() {
    if (!current) return;
    current = null;
    root.replaceChildren();
    root.scrollTop = 0;
    root.scrollLeft = 0;
  }

  return {
    update(doc, {kind = doc?.kind, path = doc?.path || doc?.name || '', mapSettings} = {}) {
      if (!doc) {
        clear();
        return;
      }
      const {id = doc, text = ''} = doc;
      const language = getLanguage();
      const sameDoc = current?.id === id;
      if (sameDoc && current.text === text && current.kind === kind && current.path === path
        && current.language === language && current.mapSettings === mapSettings) return;

      const snapshot = current = {id, text, kind, path, language, mapSettings};
      const render = Object.hasOwn(renderers, kind) && renderers[kind];
      const formatted = render && text && text.length <= previewLimit;
      if (!formatted || !sameDoc) show(sourcePreview(text, kind), sameDoc);
      if (formatted) {
        // Damaged sources and unavailable renderers remain readable as text.
        render(text, path, mapSettings).catch(() => sourcePreview(text, kind)).then(content => {
          if (current === snapshot) show(content, true);
        });
      }
    },
    clear,
  };
}
