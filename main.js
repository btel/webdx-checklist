import * as Automerge from "automerge";
import throttle from "just-throttle"

// a quick and safer way to create an HTMLElement object
function h(tag, attributes, ...children) {
  const element = document.createElement(tag);
  if (attributes) {
    Object.entries(attributes).forEach((entry) => {
      element.setAttribute(entry[0], entry[1]);
    });
  }
  element.append(...children);
  return element;
}

// convert raw HTML string to an HTMLElement object, WARNING: don't use with user input
function fromHTML(html) {
  const element = document.createElement('div');
  element.innerHTML = html;
  return element.firstChild
}

const dragIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" class="size-6"><path d="M8.25 6a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm10.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM8.25 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm10.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM8.25 18a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm10.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z"/></svg>`;

const toDataURI = async function(inputData) {
  return new Promise(function (res, rej) {
    Object.assign(new FileReader(), {
      onload (e) {
        return res(e.target.result);
      }
    }).readAsDataURL(new Blob([inputData]));
  });
};

const toByteArray = async function(inputData) {
  return new Promise(function (res, rej) {
    const xhr = Object.assign(new XMLHttpRequest(), {
      responseType: 'arraybuffer',
      onload () {
        if (xhr.status !== 200) {
          return rej(new Error('problem!'));
        }

        res(new Uint8Array(xhr.response))
      },
    });
    xhr.open('GET', inputData);
    xhr.send();
  });
};

const getSummaryText = function(checklistItems) {
  if (checklistItems.length <= 0) {
    return undefined;
  }
  const numDoneItems = checklistItems.filter(item => item.done).length;
  const numTotalItems = checklistItems.length;
  return `${numDoneItems} / ${numTotalItems} done`;
}

/**
 * Items sorted by their `order` field (see ControlMoveByGuid). Items without
 * one (created before reordering existed) keep their position in the
 * underlying list. The guid tie-break makes the sort deterministic on every
 * peer.
 */
const getSortedItems = function(checklistItems) {
  return checklistItems
    .map((item, index) => ({ item, index }))
    .sort(function (a, b) {
      const aOrder = a.item.order !== undefined ? a.item.order : a.index + 1e12;
      const bOrder = b.item.order !== undefined ? b.item.order : b.index + 1e12;
      if (aOrder !== bOrder) {
        return aOrder - bOrder;
      }
      return a.item.guid < b.item.guid ? -1 : 1;
    })
    .map((entry) => entry.item);
}

/**
 * Extract items from text.
 * It is tolerable to non-perfect Markdown formatting.
 * @param {string} string
 * @returns {Array<{ text: string, done: boolean }>}
 * @example
 * parseItems(`
 *   - [ ] Task 1
 *
 *   - [x] Task 2
 *   Task 3
 *   - [X] Task 4
 *   [x] Task 5
 * `)
 */
const parseItems = function(string) {
  return string
    .split('\n')
    .map(s => s.trim())
    .filter(s => s.length > 0)
    .map(s => {
      const match = s.match(/^\s*(?:[-\*]\s{0,2})?\[[x ]\]?\s*/i);
      if (!match) {
        return { text: s, done: false };
      }
      const isDonePart = match[0];
      const done = isDonePart.includes('x') || isDonePart.includes('X');
      // Yep, the remaining part could be empty in theory.
      return { text: s.substring(isDonePart.length), done };
    });
}

const initDocument = function () {
  /**
   * Magic! Jk, it's a result of running
   *
   * ```javascript
   * const doc = Automerge.change(Automerge.init(), function(doc) {
   *   doc.items = [];
   * });
   * const change = Automerge.getLastLocalChange(doc);
   * ```
   *
   * If you don't trust it, you can run the code above and replace the below
   * with the result.
   *
   * The reason we need this is because We cannot just do
   * `Automerge.change(doc, d => d.items = [])` on each peer because it would
   * create a different change (Uint8Array) every time,
   * so doc histories would diverge between peers (and between app launches).
   * Also we cannot just `if (!doc.items) doc.items = []` on each peer
   * because they could override each other's changes this way if they
   * do this at the same time.
   * This trick is described here: https://automerge.org/docs/cookbook/modeling-data/#setting-up-an-initial-document-structure
   */
  const _initDocChange = new Uint8Array([
    133, 111, 74, 131, 158, 180, 12, 193, 1, 52, 0, 16, 29, 97, 134, 193, 213,
    87, 75, 205, 178, 53, 144, 176, 175, 249, 113, 246, 1, 1, 140, 155, 145,
    168, 6, 0, 0, 5, 21, 7, 52, 1, 66, 2, 86, 2, 112, 2, 127, 5, 105, 116, 101,
    109, 115, 1, 127, 2, 127, 0, 127, 0,
  ]);
  return Automerge.applyChanges(Automerge.init(), [_initDocChange])[0];
}

const mod = {
  // VALUE

  _ValueDocument: initDocument(),
  _ValueJournaledChanges: [],
  _LastKnownSummary: undefined,
  _DraggingItem: undefined,

  // INTERFACE

  InterfaceEdit (guid) {
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen) {
      // Submit a form that's already open if another item is clicked.
      document.getElementsByClassName('AppUpdate')[0].requestSubmit();
    }

    const item = mod._ValueDocument.items.find(function (i) { return i.guid === guid; });
    if (item === undefined) {
      return;
    }
    const oldText = item.text;

    const name = document.querySelector('#' + item.guid + ' .AppListItemName');
    name.remove();

    const checkbox = document.querySelector('#' + item.guid + ' .AppListItemToggle');
    checkbox.remove();

    const saveIcon = fromHTML(
      `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 -2 24 24" width="16" height="16" stroke-width="1.5" stroke="currentColor" class="size-6"><path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>`
    );

    const form = h(
      'form', {id: item.guid + '-form', class: 'AppUpdate AppListItemForm'},
      h('input', {class: 'AppListItemUpdateField AppListItemField', type: 'text', maxlength: 200, value: oldText, autofocus: ''}),
      h('button', {class: 'AppListItemUpdateButton AppListItemButton', type: 'submit'},
        saveIcon
      ),
    );

    form.onsubmit = function () {
      event.preventDefault();

      const newText = document.querySelector(`#${ item.guid }-form .AppListItemUpdateField`).value.trim();
      form.remove();

      if (!newText.length) {
        return mod.ControlDelete(guid);
      }

      window[item.guid].appendChild(checkbox);
      window[item.guid].appendChild(name);

      if (newText !== oldText) {
        mod.ControlUpdate(guid, newText);
      } else {
        mod.ControlRefresh();
      }
    };

    window[item.guid].appendChild(form);

    // Focus on the field after it's attached
    form.querySelector('.AppListItemUpdateField').focus();
  },

  InterfaceDragStart (event) {
    // Save an item that's currently being edited instead of dragging.
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen) {
      document.getElementsByClassName('AppUpdate')[0].requestSubmit();
      return;
    }

    const handle = event.currentTarget;
    const item = handle.closest('.AppListItem');
    const list = document.querySelector('#AppList');
    if (item === null || item.parentElement !== list) {
      return;
    }

    // `touch-action: none` on the handle keeps touch devices from scrolling
    // while dragging.
    event.preventDefault();

    const grabOffsetY = event.clientY - item.getBoundingClientRect().top;
    item.classList.add('AppListItemDragging');
    mod._DraggingItem = item;

    // Translation currently applied to the item through `style.transform`.
    let translateY = 0;

    // Auto-scroll when the pointer approaches the top or bottom of the
    // viewport: the browser's native drag-scrolling is disabled by
    // `event.preventDefault()` and `touch-action: none`, so the app has to
    // scroll itself for long lists to be reorderable.
    const scrollEdgeSize = 48;
    const scrollMaxSpeed = 14;

    const scrollSpeedAt = function (clientY) {
      if (clientY < scrollEdgeSize) {
        return -scrollMaxSpeed * (1 - clientY / scrollEdgeSize);
      }
      const edgeDistance = window.innerHeight - clientY;
      if (edgeDistance < scrollEdgeSize) {
        return scrollMaxSpeed * (1 - edgeDistance / scrollEdgeSize);
      }
      return 0;
    };

    const updateDrag = function (clientY) {
      const desiredTop = clientY - grabOffsetY;
      const itemCenter = desiredTop + item.offsetHeight / 2;

      // Reorder when the item's center crosses a neighbour's midpoint. A loop
      // because one fast movement can cross several midpoints at once (browsers
      // coalesce `pointermove` events).
      let swapped = true;
      while (swapped) {
        swapped = false;
        const next = item.nextElementSibling;
        if (next && itemCenter > next.getBoundingClientRect().top + next.offsetHeight / 2) {
          list.insertBefore(item, next.nextElementSibling);
          swapped = true;
          continue;
        }
        const previous = item.previousElementSibling;
        if (previous && itemCenter < previous.getBoundingClientRect().top + previous.offsetHeight / 2) {
          list.insertBefore(item, previous);
          swapped = true;
        }
      }

      // Keep the item under the pointer, accounting for the reorder above and
      // for any scrolling done by the auto-scroll loop.
      translateY = desiredTop - (item.getBoundingClientRect().top - translateY);
      item.style.transform = `translateY(${ translateY }px)`;
    };

    let lastClientY = event.clientY;
    let scrollFrame = window.requestAnimationFrame(function autoScroll () {
      const speed = scrollSpeedAt(lastClientY);
      if (speed !== 0) {
        window.scrollBy(0, speed);
        // Reposition the item after scrolling: it lives in the scrolled
        // content, so its viewport position moved with the page.
        updateDrag(lastClientY);
      }
      scrollFrame = window.requestAnimationFrame(autoScroll);
    });

    const onMove = function (moveEvent) {
      lastClientY = moveEvent.clientY;
      updateDrag(moveEvent.clientY);
    };

    const onEnd = function () {
      window.cancelAnimationFrame(scrollFrame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);

      item.classList.remove('AppListItemDragging');
      item.style.transform = '';
      mod._DraggingItem = undefined;

      // Describe the drop position relative to the neighbours instead of by
      // index, so that items added or removed by peers in the meantime don't
      // shift it.
      const beforeGuid = item.nextElementSibling !== null ? item.nextElementSibling.id : null;
      const afterGuid = item.previousElementSibling !== null ? item.previousElementSibling.id : null;
      mod.ControlMoveByGuid(item.id, beforeGuid, afterGuid);
    };

    // Listeners on `window` instead of the handle and pointer capture: moving
    // the item in the DOM with `insertBefore` makes browsers drop the capture,
    // which would silently stop the drag after the first reorder.
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  },

  // CONTROL

  ControlCreate (inputData) {
    // If a task is being edited make sure to save it.
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen) {
      document.getElementsByClassName('AppUpdate')[0].requestSubmit();
    }

    const newText = inputData.trim()
    if (!newText.length) {
      return;
    }

    const created = Date.now();

    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      // New items go to the top: their order is lower than every existing one.
      const minOrder = doc.items.reduce(function (min, item) {
        return item.order !== undefined ? Math.min(min, item.order) : min;
      }, 0);
      doc.items.unshift({
        guid: created.toString(36),
        text: newText,
        done: false,
        created,
        creator: window.webxdc.selfAddr,
        order: minOrder - 1,
      })
    }));

    window.AppCreateField.value = '';
  },

  ControlToggle(guid) {
    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      const item = doc.items.find(function (i) { return i.guid === guid; });
      if (item !== undefined) {
        item.done = !item.done;
      }
    }));
  },

  ControlUpdate (guid, text) {
    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      const item = doc.items.find(function (i) { return i.guid === guid; });
      if (item !== undefined) {
        item.text = text;
      }
    }));
  },

  ControlMoveByGuid (guid, beforeGuid, afterGuid) {
    const oldOrder = getSortedItems(mod._ValueDocument.items).map(function (item) {
      return item.guid;
    });

    const fromIndex = oldOrder.indexOf(guid);
    if (fromIndex === -1) {
      // The item was deleted by a peer in the meantime.
      return mod.ControlRefresh();
    }

    let toIndex;
    if (beforeGuid !== null) {
      toIndex = oldOrder.indexOf(beforeGuid);
    } else if (afterGuid !== null) {
      toIndex = oldOrder.indexOf(afterGuid) + 1;
    } else {
      toIndex = oldOrder.length;
    }
    if (toIndex === -1) {
      // The neighbour we dropped next to was deleted by a peer.
      toIndex = oldOrder.length;
    }

    const newOrder = oldOrder.slice();
    newOrder.splice(fromIndex, 1);
    // Compensate for the removal so that the item really lands next to the
    // neighbour it was dropped next to.
    const insertIndex = Math.max(0, Math.min(toIndex > fromIndex ? toIndex - 1 : toIndex, newOrder.length));
    newOrder.splice(insertIndex, 0, guid);

    if (newOrder.join('\n') === oldOrder.join('\n')) {
      // Dropped at the same position. Still refresh in case the document
      // changed while the item was being dragged.
      return mod.ControlRefresh();
    }

    // Reindexing instead of moving the item inside the list because Automerge
    // objects cannot be re-inserted into a list they are already part of
    // ("Cannot create a reference to an existing document object"). Writing an
    // `order` field on each item is a regular map-field change: it merges
    // cleanly and keeps the item objects, and concurrent edits to them, intact.
    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      newOrder.forEach(function (itemGuid, rank) {
        const item = doc.items.find(function (i) { return i.guid === itemGuid; });
        if (item !== undefined) {
          item.order = rank;
        }
      });
    }));
  },

  ControlRefresh () {
    mod._StoreRefresh(Automerge.change(mod._ValueDocument, function (doc) {}));
  },

  ControlDelete (guid) {
    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      const index = doc.items.findIndex(function (i) { return i.guid === guid; });
      if (index !== -1) {
        doc.items.splice(index, 1);
      }
    }));
  },

  ControlOpenMenu () {
    document.getElementById('MenuItems').classList.add("showing");
    document.getElementById('MenuBg').classList.remove("hidden");
    document.getElementById('MenuBg').onclick = AppBehaviour.ControlCloseMenu
  },

  ControlCloseMenu() {
    document.getElementById('MenuBg').classList.add("hidden");
    document.getElementById('MenuItems').classList.remove("showing");
  },

  ControlEditTitle () {
    AppBehaviour.ControlCloseMenu()
    document.getElementById('AppHeading').contentEditable = true;
    document.getElementById('AppHeading').focus();

    // If a task is being edited make sure to save it.
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen) {
      document.getElementsByClassName('AppUpdate')[0].requestSubmit();
    }

    // Save when enter is pressed    
    document.getElementById('AppHeading').addEventListener('keydown', (e) => {
      if(e.keyCode == 13) {
        AppBehaviour.ControlSaveTitle();
      }
    });

    // Save when the field is not focused   
    document.getElementById('AppHeading').addEventListener('blur', (e) => {
      AppBehaviour.ControlSaveTitle();
    });
  },

  ControlSaveTitle () {
    document.getElementById('AppHeading').contentEditable = false;
    const titleText = document.getElementById('AppHeading').innerText
      .replaceAll("\n", " ")
      .replaceAll("\r", "")
    document.getElementById('AppHeading').innerText = titleText

    webxdc.sendUpdate({
      payload: { changes: [] },
      document: titleText,
    }, `New title: ${titleText}`);
  },

  async ControlImport () {
    AppBehaviour.ControlCloseMenu();

    const files = await webxdc.importFiles({
      extensions: ['.txt', '.md'],
      mimeTypes: ['text/plain', 'text/markdown'],
      multiple: true,
    });

    const now = Date.now();
    let newItemInd = 0;
    const items = (await Promise.all(
      files.map(async (f) => {
        const bareItems = parseItems(await f.text());
        return bareItems.map((item) => ({
          ...item,
          guid: now.toString(36) + newItemInd++,
          created: now,
          creator: window.webxdc.selfAddr,
        }));
      })
    )).flat();

    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      const minOrder = doc.items.reduce(function (min, item) {
        return item.order !== undefined ? Math.min(min, item.order) : min;
      }, 0);
      // `unshift` places `items[0]` topmost, so it also gets the lowest order.
      // Decreasing further with `i` keeps the items of multiple files in order.
      doc.items.unshift(...items.map(function (item, i) {
        return { ...item, order: minOrder - items.length + i };
      }));
    }));
  },

  ControlExport () {
    AppBehaviour.ControlCloseMenu()

    const title = document.getElementById('AppHeading').innerText;
    // Markdown-style
    const itemsText = getSortedItems(this._ValueDocument.items).map(item => {
      return `- [${item.done ? 'x' : ' '}] ${item.text}`;
    }).join('\n');

    webxdc.sendToChat({
      // Yes, both text and a file
      text: title + "\n\n" + itemsText,
      file: {
        name: 'checklist.txt',
        plainText: itemsText,
      }
    });
  },

  ControlCleanup() {
      AppBehaviour.ControlCloseMenu()
      mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
          for (let index = doc.items.length - 1; index >= 0; index--){
                if (doc.items[index].done){
                    doc.items.splice(index, 1);
                }
          }
      }));
  },

  _ControlJournal (payload) {
    const info = window.webxdc.selfName + ' updated the list';
    window.webxdc.sendUpdate({
      payload,
      info,
      summary: getSummaryText(this._ValueDocument.items),
    }, info);
  },

  async _StoreChange (inputData) {
    mod._ValueDocument = inputData;

    mod.ReactDocument(inputData);
    
    mod._ValueJournaledChanges.push(await toDataURI(Automerge.getLastLocalChange(inputData)));

    // TODO perf: throttle `sendUpdate`, batch updates
      // journal
      mod._ControlJournal({
        changes: mod._ValueJournaledChanges,
      });
      mod._ValueJournaledChanges = [];
  },

  async _StoreRefresh (inputData) {
    mod.ReactDocument(inputData);
  },

  // MESSAGE

  async MessageDidArrive (inputData) {
    // Sync part:
    const newDocumentTitle = inputData.document;
    if (newDocumentTitle != undefined) {
      document.getElementById('AppHeading').innerText = newDocumentTitle;
    }
    if (inputData.summary != undefined) {
      this._LastKnownSummary = inputData.summary;
    }

    // Async part:

    const stateDidChange = inputData.payload.changes?.length > 0;
    if (stateDidChange) {
      const changes = await Promise.all(inputData.payload.changes.map(toByteArray));
      mod._ValueDocument = Automerge.applyChanges(mod._ValueDocument, changes)[0];
      this._ThrottledUpdateUi();
    }

    if (
      // Update the summary then and only then when the state gets updated, for
      // extra protection against peers updating `summary` in an infinite loop.
      stateDidChange
    ) {
      this._ThrottledMaybeUpdateSummary();
    }
  },

  // The main purpose of throttle is the case when the app has just been opened
  // and the update listener gets invoked for all the stored updates.
  // Why not just execute it on `update.serial === update.max_serial`?
  // Because the update handler function is async, and a previous update could
  // finish getting handled than the last one.
  //
  // TODO flush on page close (see https://docs.webxdc.org/spec.html#discouraged-practises)?
  // Though the 300ms delay is good enough.
  _ThrottledMaybeUpdateSummary: throttle(function() {
    const correctSummaryText = getSummaryText(this._ValueDocument.items);
    if (this._LastKnownSummary === correctSummaryText) {
      return;
    }

    // "Why not just only send `summary` when we do an update to the doc
    // ourselves?" Because it might so happen that two peers added an item at
    // the same time, so each one would increment their counter by just one,
    // when the correct count would increase by two.
    //
    // "On the other hand, why not only update `summary` here?" It for
    // efficiency, so we don't have to `sendUpdate` twice in a row.
    webxdc.sendUpdate({
      payload: { changes: [] },
      summary: correctSummaryText,
    }, `New summary: ${correctSummaryText}`);
  }, 300, { leading: false, trailing: true }),

  _ThrottledUpdateUi: throttle(function() {
    mod.ReactDocument(mod._ValueDocument);
  }, 0, { leading: false, trailing: true }),

  // REACT

  async ReactDocument (doc) {
    // Don't update the interface when it's currently being edited or when an
    // item is being dragged.
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen || mod._DraggingItem !== undefined) {
      return;
    }

    const list = document.querySelector('#AppList');
    list.innerHTML = '';
    getSortedItems(doc.items).forEach((item) => {
      const checkboxAttrs = {class: 'AppListItemToggle', type: 'checkbox', onclick: `AppBehaviour.ControlToggle('${ item.guid }');`};
      if (item.done) checkboxAttrs['checked'] = "";
      const element = h(
        'li', {id: item.guid, class: 'AppListItem' + (item.done? ' AppListItemDone' : '')},
        h('input', checkboxAttrs),
        h('span', {class: 'AppListItemName', onclick: `AppBehaviour.InterfaceEdit('${ item.guid }');`}, item.text),
        h('span', {class: 'AppListItemDrag', onpointerdown: 'AppBehaviour.InterfaceDragStart(event);', 'aria-label': 'Drag to reorder'}, fromHTML(dragIconSvg)),
      );
      list.appendChild(element);
    })
  },

  // SETUP

  _SetupMethods () {
    return Object.keys(mod).filter(function (e) {
      return e.match(/^Setup/);
    });
  },

  SetupListener () {
    window.webxdc.setUpdateListener((...args) => mod.MessageDidArrive(...args));
  },

  // LIFECYCLE

  LifecyclePageDidLoad () {
    return mod._SetupMethods().forEach(function (e) {
      return mod[e]();
    });
  },
};

if (typeof module !== 'undefined') {
  module.exports = mod;
}

window.AppBehaviour = mod;

window.onload = () => {
  AppBehaviour.LifecyclePageDidLoad();

  // Show the body when everything has been loaded
  // to prevent flashing of unstyled content.
  setTimeout(() => {
    document.body.style.opacity = 1;
  }, 200);

  document.getElementById("AppCreateField").addEventListener('focus', () => {
    // If a task is being edited at the same time, make sure to save it.
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen) {
      document.getElementsByClassName('AppUpdate')[0].requestSubmit();
    }
  });

  // Make sure to focus when opening the app
  document.getElementById("AppCreateField").focus();
}
