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

  OLSKControllerRoutes () {
    return [{
      OLSKRoutePath: '/#name=MainDevice&addr=MainDevice@local.host',
      OLSKRouteMethod: 'get',
      OLSKRouteSignature: 'AppMainRoute',
      OLSKRouteFunction (req, res, next) {
        return res.render(require('path').join(__dirname, 'index.html'));
      },
    }, {
      OLSKRoutePath: '/#name=PeerDevice&addr=PeerDevice@local.host',
      OLSKRouteMethod: 'get',
      OLSKRouteSignature: 'AppPeerRoute',
      OLSKRouteFunction (req, res, next) {
        return res.render(require('path').join(__dirname, 'index.html'));
      },
    }];
  },

  // VALUE

  _ValueDocument: initDocument(),
  _ValueJournaledChanges: [],
  _LastKnownSummary: undefined,

  // INTERFACE

  InterfaceEdit (index) {
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen) {
      // Submit a form that's already open if another item is clicked.
      document.getElementsByClassName('AppUpdate')[0].requestSubmit();
    }

    const item = mod._ValueDocument.items[index];
    const oldText = item.text;

    const name = document.querySelector('#' + item.guid + ' .AppListItemName');
    name.remove();

    const checkbox = document.querySelector('#' + item.guid + ' .AppListItemToggle');
    checkbox.remove();

    const deleteIcon = fromHTML(
      `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" width="16" height="16" stroke-width="1.5" stroke="currentColor" class="size-6"><path stroke-linecap="round" stroke-linejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>`
    );

    const saveIcon = fromHTML(
      `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 -2 24 24" width="16" height="16" stroke-width="1.5" stroke="currentColor" class="size-6"><path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>`
    );

    const form = h(
      'form', {id: item.guid + '-form', class: 'AppUpdate AppListItemForm'},
      h('input', {class: 'AppListItemUpdateField AppListItemField', type: 'text', maxlength: 200, value: oldText, autofocus: ''}),
      h('button', {class: 'AppListItemUpdateButton AppListItemButton', type: 'submit'},
        saveIcon
      ),
      h('button', {class: 'AppListClearButton AppListItemButton', onclick: `AppBehaviour.ControlDelete(${ index })`},
        deleteIcon
      ),
    );

    form.onsubmit = function () {
      event.preventDefault();

      const newText = document.querySelector(`#${ item.guid }-form .AppListItemUpdateField`).value.trim();
      form.remove();

      if (!newText.length) {
        return mod.ControlDelete(index);
      }

      window[item.guid].appendChild(checkbox);
      window[item.guid].appendChild(name);

      if (newText !== oldText) {
        mod.ControlUpdate(index, newText);
      }
    };

    window[item.guid].appendChild(form);

    // Focus on the field after it's attached
    form.querySelector('.AppListItemUpdateField').focus();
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
      doc.items.unshift({
        guid: created.toString(36),
        text: newText,
        done: false,
        created,
        creator: window.webxdc.selfAddr,
      })
    }));

    window.AppCreateField.value = '';
  },

  ControlToggle(index) {
    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      const item = doc.items[index];
      item.done = !item.done;
      const clone = {
        guid: item.guid,
        text: item.text,
        done: item.done,
        created: item.created,
        creator: item.creator,
      }
      doc.items.splice(index, 1);
      if (item.done) {
        doc.items.push(clone);
      } else {
        doc.items.unshift(clone);
      }
    }));
  },

  ControlUpdate (index, text) {
    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      doc.items[index].text = text;
    }));
  },

  ControlDelete (index) {
    mod._StoreChange(Automerge.change(mod._ValueDocument, function (doc) {
      doc.items.splice(index, 1);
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
      doc.items.unshift(...items);
    }));
  },

  ControlExport () {
    AppBehaviour.ControlCloseMenu()

    const title = document.getElementById('AppHeading').innerText;
    // Markdown-style
    const itemsText = this._ValueDocument.items.map(item => {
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
    const list = document.querySelector('#AppList');
    list.innerHTML = '';
    doc.items.forEach((item, index) => {
      const checkboxAttrs = {class: 'AppListItemToggle', type: 'checkbox', onclick: `AppBehaviour.ControlToggle(${ index });`};
      if (item.done) checkboxAttrs['checked'] = "";
      const element = h(
        'li', {id: item.guid, class: 'AppListItem' + (item.done? ' AppListItemDone' : '')},
        h('input', checkboxAttrs),
        h('span', {class: 'AppListItemName', onclick: `AppBehaviour.InterfaceEdit(${ index });`}, item.text),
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
    // If a task is being edited make sure to save it.
    const editAlreadyOpen = document.getElementsByClassName('AppUpdate').length > 0
    if (editAlreadyOpen) {
      document.getElementsByClassName('AppUpdate')[0].requestSubmit();
    }
  });
}
