import {EditorView} from '@codemirror/view';

// Each visible pane has its own viewport. Only the active editor receives editing commands.
export function createDocumentPanes({stateFor, previewFor, toolsFor, loadSource, onError}) {
  const panes = new WeakMap();

  function clear(root) {
    const previous = panes.get(root);
    if (!previous) return;
    panes.delete(root);
    previous.editor?.destroy();
    previous.preview?.viewSession?.dispose();
    previous.preview?.planningDispose?.();
    previous.preview?.odfDispose?.();
    previous.preview?.paneDispose?.();
    root.replaceChildren();
  }

  function update(root, doc, pane, {preview, styleKey, fontSize}) {
    const previous = panes.get(root);
    if (previous?.id === doc.id && previous.name === doc.name && previous.previewMode === preview &&
      previous.styleKey === styleKey) {
      if (previous.text === doc.text) return;
      if (previous.editor && previous.editor.state.doc.toString() === previous.text) {
        // Retain the inactive pane's caret and viewport when another view edits the same document.
        const before = previous.text, after = doc.text;
        let from = 0, tail = 0;
        while (from < before.length && from < after.length && before[from] === after[from]) from++;
        while (tail < before.length - from && tail < after.length - from &&
          before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
        previous.editor.dispatch({changes:{from,to:before.length-tail,insert:after.slice(from,after.length-tail)}});
        previous.text = after;
        return;
      }
    }
    clear(root);
    const owner = root.ownerDocument;
    const model = {id:doc.id,name:doc.name,text:doc.text,previewMode:preview,styleKey};
    panes.set(root, model);
    const toolbar = owner.createElement('div');
    toolbar.className = 'document-tools document-pane-tools';
    toolbar.innerHTML = toolsFor(doc, preview);
    root.style.setProperty('--document-pane-font',fontSize+'px');
    root.append(toolbar);
    if (preview) {
      const rendered = owner.createElement('article');
      model.preview = rendered;
      root.append(rendered);
      const alive = () => panes.get(root) === model && root.isConnected;
      Promise.resolve(previewFor(rendered, doc, alive)).catch(error => {
        if (alive()) onError(error,rendered);
      });
      return;
    }
    const source = owner.createElement('div');
    source.className = 'document-pane-source';
    root.append(source);
    const state = stateFor(doc, pane);
    model.editor = new EditorView({state,parent:source});
    loadSource?.(doc,model.editor,()=>panes.get(root)===model);
    const caret = pane?.caret;
    if (caret?.docId === doc.id) requestAnimationFrame(() => {
      if (panes.get(root) !== model) return;
      model.editor.scrollDOM.scrollTop = caret.top;
      model.editor.scrollDOM.scrollLeft = caret.left;
    });
  }

  function target(root, event) {
    if (!root || !event) return null;
    const element = event.target instanceof Element ? event.target : null;
    const command = element?.closest('[data-pane-mirror-action]')?.dataset.paneMirrorAction;
    if (command) return {command};
    const button=element?.closest('button');
    if(button&&panes.get(root)?.preview?.contains(button))return {previewButton:buttonIdentity(button)};
    const editor = panes.get(root)?.editor;
    if (editor && element && editor.dom.contains(element)) {
      const offset = editor.posAtCoords({x:event.clientX,y:event.clientY},false);
      return offset===null ? null : {offset};
    }
    return null;
  }

  return {update,clear,target};
}

function buttonIdentity(button){
  const data=[...button.attributes].filter(attribute=>attribute.name.startsWith('data-'))
    .map(attribute=>[attribute.name,attribute.value]);
  return JSON.stringify([button.id,data,button.getAttribute('aria-label'),button.title,button.textContent.trim()]);
}

export function replayPreviewButton(root,identity){
  const button=[...root.querySelectorAll('button')].find(item=>buttonIdentity(item)===identity);
  if(!button||button.disabled)return false;
  button.click();
  return true;
}
