// ==UserScript==
// @name         Universal In/Out-put Helper
// @namespace    local.typewriter
// @version      1.2.1
// @description  选中文字后按 Alt + C 复制。Ctrl + Shift + V 整段填入，Alt + V 逐字输入，Alt + Y 打开右侧面板，Esc 停止。
// @homepageURL  https://github.com/ComplicatedWinds/UniversalInOutPutHelper#readme
// @supportURL   https://github.com/ComplicatedWinds/UniversalInOutPutHelper/issues
// @updateURL    https://raw.githubusercontent.com/ComplicatedWinds/UniversalInOutPutHelper/master/typewriter.user.js
// @downloadURL  https://raw.githubusercontent.com/ComplicatedWinds/UniversalInOutPutHelper/master/typewriter.user.js
// @match        https://*/*
// @match        http://*/*
// @run-at       document-start
// @sandbox      raw
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_setClipboard
// ==/UserScript==

/*
 * Universal In/Out-put Helper · 通用输入输出助手
 *
 * 使用
 *   Alt + C          复制选中的纯文本。正文无法选中时先按一次，拖选后再按一次。
 *   Alt + Y          在右侧打开输入面板。写入失败时，在原输入框重新打开可找回草稿。
 *   Alt + V          逐字输入剪贴板文字。默认每字 100 毫秒，可调 20 至 5000 毫秒。
 *   Ctrl + Shift + V 一次填入本次粘贴事件中的纯文本。
 *   Esc              关闭面板或停止逐字输入，已写入部分保留。
 *   帮助             浏览器右上角的油猴或脚本猫菜单，以及面板右上角。
 *                    「使用说明」打开快速指南，「详细使用说明」打开 GitHub 项目首页。
 *
 * 范围
 *   复制只取用户主动选择的文字，不扫描整页，不复制密码框，不做图片识别。
 *   输入支持普通文本框、搜索框、电话框、多行框、同源 UEditor 答题区及 CodeMirror 5/6、Ace、Monaco。
 *   选中内容会被替换。单行框不接收换行。失焦、内容或选区异常时停止，写入后请核对。
 *   普通文本框优先使用浏览器的撤销记录，代码编辑器使用各自的编辑接口。
 *   不自动保存或提交。脚本不上传文字，目标网页仍可以读取写入其中的内容。
 *
 * 权限
 *   在 HTTP/HTTPS 页面开始加载时注册快捷键。使用页面上下文以访问代码编辑器实例。
 *   GM_registerMenuCommand 注册扩展菜单，GM_openInTab 仅在点击说明时打开新标签页。
 *   GM_setClipboard 用于主动复制选区。只有 Alt + V 会请求读取系统剪贴板。
 *
 * 发布与更新
 *   仓库根目录放置 typewriter.user.js、试用.html、README.md 和 QUICKSTART.md。
 *   更换仓库或分支时运行 node configure.cjs https://github.com/用户名/仓库名 分支名
 *   发布新脚本时递增 @version，保留 @name、@namespace 和更新文件路径。
 */
(() => {
  'use strict';

  const GITHUB_REPO = 'ComplicatedWinds/UniversalInOutPutHelper';
  const GITHUB_BRANCH = 'master';
  const projectURL = `https://github.com/${GITHUB_REPO}`;

  // 仅在主动点选时打开说明，保留正在编辑的页面和面板草稿。
  function openHelp(detailed) {
    const helpURL = detailed ? `${projectURL}#readme` : `${projectURL}/blob/${GITHUB_BRANCH}/QUICKSTART.md`;
    if (typeof GM_openInTab === 'function') {
      GM_openInTab(helpURL, { active: true });
    } else {
      window.open(helpURL, '_blank', 'noopener,noreferrer');
    }
  }

  // 间隔和待输入内容只在当前页面内存中使用，不写入浏览器存储。
  let interval = 100;
  let ui, pending, pasteOnce, stopTyping, stopSelecting, noticeTimer;
  const drafts = new WeakMap();

  // 部分网页组件包含独立的 DOM 树，需要找到真正接收键盘输入的内部元素。
  function focusedField(doc = document) {
    let field = doc.activeElement;
    while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
    return field;
  }

  function visible(field, doc = document) {
    return field.isConnected && field.ownerDocument === doc &&
      !field.matches(':disabled, [readonly], [aria-disabled="true"], [aria-readonly="true"]') &&
      !field.closest('[inert]') && field.getClientRects().length > 0 &&
      (field.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);
  }

  function editable(field) {
    return (field instanceof HTMLTextAreaElement ||
      (field instanceof HTMLInputElement && ['text', 'search', 'tel'].includes(field.type))) && visible(field);
  }

  // UEditor 的正文位于独立的同源文档中。只连接当前框，不按题号猜测隐藏的表单字段。
  const ueFrameSelector = 'iframe[id^="ueditor_"], .edui-editor-iframeholder iframe';

  function ueInstance(frame) {
    const body = frame.contentDocument?.body;
    if (!body) return null;
    if (frame.matches(ueFrameSelector)) {
      const editor = frame.contentWindow.editor;
      if (editor?.body === body) return editor;
    }
    return Object.values(window.UE?.instants || {}).find(item => item?.body === body) || null;
  }

  // 代码编辑器的输入控件经常只是临时缓冲区，不能把它当作文档。
  function editorRoot(field) {
    if (!field || field.matches('input')) return null;
    if (field instanceof HTMLIFrameElement) {
      return field.contentDocument && (field.matches(ueFrameSelector) || ueInstance(field)) ? field : null;
    }
    return field.closest('.CodeMirror, .cm-editor, .ace_editor, .monaco-editor');
  }

  // 只读取这次调用时的选区。编辑器的隐藏输入框可能装有其他内容，不直接复制它。
  function selectionText(field) {
    // 从扩展菜单调用时，按焦点进入同源子页面，不读取其它框或外层残留的选区。
    while (field?.matches('iframe')) {
      if (!field.contentDocument) return '';
      field = focusedField(field.contentDocument);
    }
    const root = editorRoot(field);
    if (root) {
      try {
        // 复制和写入分别判断。只读代码区也可以有真实选区，仅读取选中的片段。
        return connectEditor(root, field).selectedText();
      } catch {
        // 未识别的编辑器只尝试浏览器的可见选区。
        if (field.matches('textarea')) return '';
      }
    } else if (field?.matches('input, textarea')) {
      if (field.type === 'password' || field.selectionStart == null || !field.getClientRects().length) return '';
      return field.value.slice(field.selectionStart, field.selectionEnd);
    }
    const selection = field?.getRootNode().getSelection?.() || field?.ownerDocument.getSelection();
    return selection?.toString() || '';
  }

  // 没有选区时按 Alt + C，临时允许拖选网页正文。不改变输入控件的鼠标操作。
  function allowSelection() {
    const style = document.createElement('style');
    style.textContent = ':root body, :root body * { -webkit-user-select:text !important; user-select:text !important }';
    document.documentElement.append(style);
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const allow = event => {
      if (event.target.closest?.('input, textarea, button, select, [contenteditable="true"]')) return stopSelecting();
      event.stopImmediatePropagation();
    };
    window.addEventListener('mousedown', allow, options);
    window.addEventListener('selectstart', allow, options);
    stopSelecting = () => {
      clearTimeout(timer);
      controller.abort();
      style.remove();
      stopSelecting = null;
      ui.bar.hidden = true;
    };
    const duration = 15000;
    const timer = setTimeout(stopSelecting, duration);
    window.addEventListener('blur', stopSelecting, options);
    notice('请在 15 秒内拖选正文，再按 Alt + C 复制 · Esc 取消', false, duration);
  }

  async function writeClipboard(text) {
    if (typeof GM_setClipboard === 'function') {
      try {
        if (await GM_setClipboard(text, 'text') !== false) return;
      } catch { /* 扩展不可用时改用浏览器 */ }
    }
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    // HTTP 页面可能没有剪贴板 API。只处理这次主动复制，并明确写入选中的纯文本。
    let copied = false;
    function onCopy(event) {
      event.stopImmediatePropagation();
      event.preventDefault();
      event.clipboardData.setData('text/plain', text);
      copied = true;
    }
    window.addEventListener('copy', onCopy, true);
    try {
      if (!document.execCommand('copy') || !copied) throw new Error('浏览器未允许复制');
    } finally {
      window.removeEventListener('copy', onCopy, true);
    }
  }

  async function copySelection() {
    if (stopTyping || ui?.dialog.open) return;
    const field = focusedField();
    const text = selectionText(field); // 恢复禁选样式后，浏览器可能不再返回选中文字。
    if (stopSelecting) stopSelecting();
    else if (!text && !field?.matches('input, textarea, iframe') && !field?.isContentEditable && !editorRoot(field)) {
      return allowSelection();
    }
    if (!text) return notice('请先选中文字');
    let message = '已复制选中文字';
    try {
      await writeClipboard(text);
    } catch {
      message = '未能复制，请检查脚本管理器或浏览器的剪贴板权限';
    }
    if (!stopTyping && !ui?.dialog.open) notice(message, false, 2400);
  }

  class EditorError extends Error {}
  function checkEditor(condition, message = '代码编辑器或文档已切换') {
    if (!condition) throw new EditorError(message);
  }

  function oneSelection(count) {
    checkEditor(count === 1, '请只保留一个光标或一处选区');
  }

  // UEditor 的空段常为 <p><br></p>，innerText 会多算换行，textContent 又会漏掉段落。
  // 按同一规则计算正文与选区偏移，忽略编辑器在空光标处放的占位符。
  function answerText(text) {
    return text.replace(/[\u200b\ufeff]/g, '').replace(/\xa0/g, ' ');
  }

  function readAnswer(body, range) {
    let value = '', start, end;
    function position(node, offset) {
      if (node === range.startContainer && offset === range.startOffset) start = value.length;
      if (node === range.endContainer && offset === range.endOffset) end = value.length;
    }
    function visit(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const at = offset => value.length + answerText(node.data.slice(0, offset)).length;
        if (node === range.startContainer) start = at(range.startOffset);
        if (node === range.endContainer) end = at(range.endOffset);
        value += answerText(node.data);
        return;
      }
      if (node.nodeName === 'BR' && node.nextSibling) value += '\n';
      if (node.nodeName === 'IMG') value += '\ufffc';
      let index = 0;
      for (const child of node.childNodes) {
        position(node, index++);
        if (child.previousSibling && /^(P|DIV|LI)$/.test(child.nodeName)) value += '\n';
        visit(child);
      }
      position(node, index);
    }
    visit(body);
    checkEditor(start != null && end != null, '请将光标放在答题正文中');
    return { value, start, end };
  }

  function connectAnswer(frame) {
    const doc = frame.contentDocument, body = doc.body, ue = ueInstance(frame);
    let saved;
    function checkTarget() {
      checkEditor(frame.contentDocument === doc && doc.body === body && ueInstance(frame) === ue,
        '答题框已切换，请重新选择');
      checkEditor(body?.isContentEditable && visible(body, doc), '答题框为只读状态或不可编辑');
    }
    function currentRange() {
      const selected = doc.getSelection();
      checkEditor(selected?.rangeCount === 1 && doc.activeElement === body, '请先点进答题正文');
      const range = selected.getRangeAt(0);
      checkEditor(body.contains(range.commonAncestorContainer), '选区超出答题框');
      return range;
    }
    return {
      name: 'UEditor 答题框', root: frame, body,
      read() {
        checkTarget();
        if (saved) checkEditor(body.innerHTML === saved.html, '原答题内容已变化，请重新选择');
        return readAnswer(body, saved?.range || currentRange());
      },
      // 打开父页面的面板会触发 UEditor 的 blur，部分版本会主动清空原生选区。
      saveSelection() {
        saved = { range: currentRange().cloneRange(), html: body.innerHTML };
      },
      restoreSelection() {
        checkTarget();
        const { range, html } = saved;
        saved = null;
        checkEditor(body.innerHTML === html && body.contains(range.commonAncestorContainer), '原答题内容已变化');
        body.focus({ preventScroll: true });
        const selected = doc.getSelection();
        selected.removeAllRanges();
        selected.addRange(range);
      },
      saveScene() { ue?.fireEvent?.('saveScene'); },
      insert(text, from, to, last) {
        // 在正文文档里插入纯文本，保留选区外的图片、公式和格式，不拼接用户提供的 HTML。
        checkEditor(doc.execCommand('insertText', false, text), '答题框未接受输入，请核对正文');
        checkTarget();
        if (!ue) return;
        // UEditor 的撤销插件在记录正文变化时会自行触发 contentchange。
        if (last && ue.undoManger) this.saveScene();
        else ue.fireEvent?.('contentchange');
        ue.sync?.();
        // 没有外层 form 时 UEditor 的 sync 不会更新它绑定的 textarea。
        if ((!ue.sync || !frame.closest('form')) && ue.textarea instanceof HTMLTextAreaElement && ue.getContent) {
          ue.textarea.value = ue.getContent();
        }
      },
    };
  }

  // selectedText 仅读取选区。写入时 read 返回文档与选区的 UTF-16 偏移量，
  // insert 仅替换当前选区。找不到可用接口时停止，避免误写临时输入框。
  function connectEditor(root, field) {
    if (root instanceof HTMLIFrameElement) return connectAnswer(root);
    const locked = '代码编辑器为只读状态';
    if (root.matches('.CodeMirror')) {
      const cm = root.CodeMirror;
      checkEditor(cm?.getInputField?.() === field, '未能连接 CodeMirror 5 的代码区');
      const doc = cm.getDoc();
      return {
        name: 'CodeMirror 5', root, eol: doc.lineSeparator?.() || '\n',
        selectedText() { return doc.getSelections().filter(Boolean).join('\n'); },
        read() {
          checkEditor(root.CodeMirror === cm && cm.getDoc() === doc && cm.getInputField() === field);
          checkEditor(!cm.getOption('readOnly') && !cm.getOption('disableInput'), locked);
          oneSelection(doc.listSelections().length);
          return { value: doc.getValue(), start: doc.indexFromPos(doc.getCursor('from')),
            end: doc.indexFromPos(doc.getCursor('to')) };
        },
        insert(text) { cm.replaceSelection(text, 'end', '+typewriter'); },
      };
    }
    if (root.matches('.cm-editor')) {
      // 各版本可能把视图附在不同节点上。只接受绑定到当前内容区的实例。
      const view = window.EditorView?.findFromDOM?.(field) || field.cmTile?.root?.view ||
        field.cmView?.rootView?.view || field.cmView?.view;
      checkEditor(view?.dom === root && view.contentDOM === field, '未能连接 CodeMirror 6 的代码区');
      return {
        name: 'CodeMirror 6', root,
        selectedText() {
          return view.state.selection.ranges.map(r => view.state.sliceDoc(r.from, r.to)).filter(Boolean).join('\n');
        },
        read() {
          const { doc, selection, readOnly } = view.state;
          checkEditor(view.contentDOM === field && view.dom === root && !view.destroyed);
          checkEditor(!readOnly && field.isContentEditable, locked);
          oneSelection(selection.ranges.length);
          return { value: doc.toString(), start: selection.main.from, end: selection.main.to };
        },
        insert(text, from, to) {
          const insert = view.state.toText(text.replace(/\n/g, view.state.lineBreak));
          view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length },
            scrollIntoView: true, userEvent: 'input' });
        },
      };
    }
    if (root.matches('.ace_editor')) {
      const ace = root.env?.editor;
      checkEditor(ace?.container === root && field.matches('.ace_text-input'), '未能连接 Ace 的代码区');
      const session = ace.getSession(), doc = session.getDocument();
      return {
        name: 'Ace', root, eol: doc.getNewLineCharacter(),
        selectedText() { return ace.selection.getAllRanges().map(r => session.getTextRange(r)).filter(Boolean).join('\n'); },
        read() {
          checkEditor(root.env?.editor === ace && ace.getSession() === session && session.getDocument() === doc);
          checkEditor(!ace.getReadOnly(), locked);
          oneSelection(ace.selection.getAllRanges().length);
          const { start, end } = ace.getSelectionRange();
          return { value: doc.getValue(), start: doc.positionToIndex(start), end: doc.positionToIndex(end) };
        },
        insert(text) {
          const end = session.replace(ace.getSelectionRange(), text);
          ace.selection.moveCursorToPosition(end);
          ace.clearSelection();
        },
      };
    }
    const api = window.monaco;
    const editor = api?.editor?.getEditors?.().find(item => item.getDomNode() === root && item.hasTextFocus());
    const model = editor?.getModel();
    checkEditor(model, '未能连接 Monaco 的代码区，请确认光标在代码正文中');
    return {
      name: 'Monaco', root, eol: model.getEOL(),
      selectedText() { return editor.getSelections().map(r => model.getValueInRange(r)).filter(Boolean).join('\n'); },
      read() {
        checkEditor(editor.getDomNode() === root && editor.getModel() === model && !model.isDisposed());
        checkEditor(!editor.getOption(api.editor.EditorOption.readOnly), locked);
        const selections = editor.getSelections();
        oneSelection(selections?.length);
        const range = selections[0];
        return { value: model.getValue(), start: model.getOffsetAt(range.getStartPosition()),
          end: model.getOffsetAt(range.getEndPosition()) };
      },
      insert(text) {
        const range = editor.getSelection();
        const lines = text.split('\n');
        const line = range.startLineNumber + lines.length - 1;
        const column = (lines.length === 1 ? range.startColumn : 1) + lines[lines.length - 1].length;
        const cursor = new api.Selection(line, column, line, column);
        checkEditor(editor.executeEdits('typewriter', [{ range, text, forceMoveMarkers: true }], [cursor]),
          '编辑器未接受此次输入');
        editor.revealPositionInCenterIfOutsideViewport(cursor.getPosition());
      },
    };
  }

  // 首次定位和后续核对使用同一套读取规则。
  function readTarget(field, editor) {
    if (!editor) {
      checkEditor(editable(field) && !editorRoot(field), '请先点进可编辑的文本框、答题框或代码区');
      return { type: field.type, value: field.value, start: field.selectionStart,
        end: field.selectionEnd, direction: field.selectionDirection };
    }
    checkEditor(visible(editor.root) && editor.root.contains(field), '原编辑区已失效或不可编辑');
    checkEditor(!field.matches(':disabled, [readonly], [aria-readonly="true"], [aria-disabled="true"]'),
      '代码编辑器为只读状态');
    return editor.read();
  }

  function editorMessage(error) {
    return error instanceof EditorError ? error.message : '无法核对编辑器中的内容，请检查正文';
  }

  // 在弹出面板或请求剪贴板权限之前，记下原文、选区和编辑器身份。
  function snapshot(field) {
    if (!ui?.host.isConnected) ui = createUI();
    try {
      const root = editorRoot(field);
      const editor = root && connectEditor(root, field);
      return { field, editor, ...readTarget(field, editor) };
    } catch (error) {
      notice(editorMessage(error));
    }
  }

  // 只认按快捷键时的那个元素，永远不按选择器查找替代项。
  function conflict(state, requireFocus) {
    const { field, type, editor, value, start, end, finalLength } = state;
    if (!ui.host.isConnected) return '页面已移除输入控件';
    if (requireFocus && (document.hidden || !document.hasFocus() || focusedField() !== field ||
        (editor?.body && !editor.body.ownerDocument.hasFocus()))) {
      return '焦点已离开原输入框';
    }
    try {
      const current = readTarget(field, editor);
      if (current.type !== type || current.value !== value) return '原输入框内容已变化';
      if (current.start !== start || current.end !== end) return '光标或选区已变化';
    } catch (error) {
      return editorMessage(error);
    }
    if (!editor && field.maxLength >= 0 && finalLength > field.maxLength) {
      return `超过网页设置的长度上限（${field.maxLength}），请缩短文字`;
    }
    return '';
  }

  // 开始前计算替换选区后的总长度，避免单行框吞掉换行或超长文字被截断。
  function validate(state, text, requireFocus = false) {
    if (!text) return '没有可输入的纯文本';
    if (!state.editor && state.type !== 'textarea' && text.includes('\n')) return '单行框不能输入换行，请移除换行或改用多行框';
    state.finalLength = state.value.length - (state.end - state.start) + text.length;
    return conflict(state, requireFocus);
  }

  function notice(message, running = false, duration = 4200) {
    if (!ui?.host.isConnected) ui = createUI();
    clearTimeout(noticeTimer);
    // 输入中只改同一文本节点，结束时才替换它，避免 Chromium 把每个字拆成一次撤销。
    if (running && ui.message.firstChild) ui.message.firstChild.data = message;
    else ui.message.textContent = message;
    ui.stop.hidden = !running;
    ui.bar.hidden = false;
    if (!running) noticeTimer = setTimeout(() => { ui.bar.hidden = true; }, duration);
  }

  // setRangeText 不会加入浏览器的撤销栈。优先让浏览器编辑当前选区，保留原生撤销和重做。
  function insertNative(field, text, multiline) {
    if (typeof document.execCommand !== 'function') return false;
    const command = text === '\n' && document.queryCommandSupported?.('insertLineBreak')
      ? 'insertLineBreak' : 'insertText';
    // Chromium 整段写入多行会为每个片段分别触发 input，目标值已是全文。
    // 仅在本次命令执行期间合并这些事件，保持一次整段填入只有一次通知。
    const combine = event => {
      if (event.isTrusted && event.composedPath()[0] === field &&
          ['insertText', 'insertLineBreak'].includes(event.inputType)) event.stopImmediatePropagation();
    };
    if (multiline) window.addEventListener('input', combine, true);
    try {
      return document.execCommand(command, false, text);
    } catch {
      return false;
    } finally {
      if (multiline) window.removeEventListener('input', combine, true);
    }
  }

  // 仅在浏览器不支持原生编辑时，给这个输入框保留本次操作的一步撤销。
  // 后续输入立即使记录失效，网页自行改写了内容也绝不回填旧值。
  function rememberFallbackUndo(field, before, after) {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const unchanged = () => focusedField() === field && editable(field) && !editorRoot(field) &&
      field.type === before.type && field.value === after;
    field.addEventListener('input', () => controller.abort(), options);
    field.addEventListener('keydown', event => {
      if (!event.isTrusted || event.isComposing || event.code !== 'KeyZ' || event.altKey || event.shiftKey ||
          !(event.ctrlKey || event.metaKey)) return;
      if (!unchanged()) return controller.abort();
      event.preventDefault();
      event.stopImmediatePropagation();
      const edit = { inputType: 'historyUndo', bubbles: true, composed: true };
      if (!field.dispatchEvent(new InputEvent('beforeinput', { ...edit, cancelable: true }))) return;
      if (controller.signal.aborted || !unchanged()) return controller.abort();
      controller.abort();
      field.setRangeText(before.value, 0, after.length, 'end');
      field.setSelectionRange(before.start, before.end, before.direction);
      field.dispatchEvent(new InputEvent('input', edit));
    }, options);
  }

  // 等待粘贴和实际写入共用失焦处理，结束后由调用者统一移除监听器。
  function onLeave(target, signal, cancel) {
    target.addEventListener('blur', cancel, { signal });
    window.addEventListener('blur', cancel, { signal });
    window.addEventListener('pagehide', cancel, { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, { signal });
  }

  // 整段写一次，逐字每次写一个完整字符。保留最后一次检查以捕捉网页异步回写。
  async function typeText(state, text, whole = false, fromPanel = false) {
    const { field, editor } = state;
    const target = editor?.body || field;
    const controller = new AbortController();
    const { signal } = controller;
    let index = 0, written = 0, timer, characters, inserting = false, fallback;

    function finish(reason) {
      if (signal.aborted) return;
      controller.abort();
      clearTimeout(timer);
      stopTyping = null;
      if (fallback && field.value === state.value && fallback.value !== state.value) {
        rememberFallbackUndo(field, fallback, state.value);
      }
      if (fromPanel && reason && (written < text.length || conflict(state, false))) {
        // 保留完整草稿。若已写入一部分，下次打开时由用户决定是否去掉重复开头。
        drafts.set(field, { text, written, end: state.end });
        reason += ' · 在原输入框按 Alt + Y 找回草稿';
      }
      const done = whole ? (editor ? `${editor.name} · 已填入` : '已一次填入纯文本') : `输入完成，共 ${index} 个字符`;
      notice(reason ? `已停止 · ${reason}` : done);
    }

    function ready() {
      if (signal.aborted) return false;
      const reason = conflict(state, true);
      if (reason) finish(reason);
      return !signal.aborted;
    }

    function step() {
      try {
        if (!ready()) return;
        if (index === characters.length) return finish();
        const { start, end, value } = state;
        const character = characters[index].replace(/\n/g, editor?.eol || '\n');
        let options, notify = false;
        const newline = character === '\n';
        if (!editor || editor.body) {
          options = {
            bubbles: true, composed: true,
            inputType: newline ? 'insertLineBreak' : 'insertText',
            data: newline ? null : character,
          };
          if (index === 0) editor?.saveScene();
          const Input = target.ownerDocument.defaultView.InputEvent;
          const accepted = target.dispatchEvent(new Input('beforeinput', { ...options, cancelable: true }));
          if (!accepted) return finish('网页取消了本次输入');
          if (!ready()) return;
        }
        inserting = true;
        if (editor) {
          editor.insert(character, start, end, index === characters.length - 1);
        } else {
          const multiline = !newline && character.includes('\n');
          const native = !fallback && insertNative(field, character, multiline);
          if (!native) {
            // 命令不可用时先重新核对，避免重复写入或覆盖网页自行更改的内容。
            if (!ready()) return;
            fallback ??= { value, start, end, type: state.type, direction: state.direction };
            field.setRangeText(character, start, end, 'end');
          }
          notify = !native || multiline;
        }
        inserting = false;
        const inserted = editor?.body ? answerText(character) : character;
        state.value = value.slice(0, start) + inserted + value.slice(end);
        state.start = state.end = start + inserted.length;
        if (notify) {
          if (!ready()) return;
          field.dispatchEvent(new InputEvent('input', options));
        }
        if (!ready()) return;
        written += characters[index].length;
        index++;
        if (!whole) notice(`逐字输入  ${index} / ${characters.length}`, true);
        timer = setTimeout(step, index === characters.length ? 120 : interval);
      } catch (error) {
        finish(editor ? editorMessage(error) : '浏览器无法继续写入，请核对当前内容');
      }
    }

    stopTyping = finish;
    const lostFocus = () => finish('焦点已离开原输入框');
    onLeave(target, signal, lostFocus);
    const interrupted = () => finish('检测到手动操作');
    for (const name of ['compositionstart', 'paste', 'cut', 'drop']) {
      target.addEventListener(name, interrupted, { capture: true, signal });
    }
    target.addEventListener('beforeinput', event => {
      if (event.isTrusted && !inserting) interrupted();
    }, { capture: true, signal });
    window.addEventListener('pointerdown', event => {
      if (event.target !== ui.host) interrupted();
    }, { capture: true, signal });
    if (editor?.body) {
      field.contentWindow.addEventListener('pointerdown', interrupted, { capture: true, signal });
      field.contentWindow.addEventListener('pagehide', lostFocus, { signal });
    }
    ui.bar.classList.toggle('top', (editor?.root || field).getBoundingClientRect().bottom > innerHeight - 100);
    // 剪贴板读取可能等待授权。等待期间也能取消，过期的结果一律丢弃。
    if (text === undefined) {
      notice('正在读取剪贴板…', true);
      try {
        text = await navigator.clipboard.readText();
        if (typeof text !== 'string') throw new Error('未能读取剪贴板');
      } catch {
        if (!ready()) return;
        finish('无法读取剪贴板');
        return showPanel(state, '未能读取剪贴板，请在上方手动粘贴，再确认输入。');
      }
      if (signal.aborted) return;
    }
    // Alt + V 和 Ctrl + Shift + V 共用校验。面板已在关闭前校验并确认重复内容。
    if (!fromPanel) {
      text = text.replace(/\r\n?/g, '\n');
      const reason = validate(state, text, true);
      if (reason) return finish(reason);
      if (sameBeginning(state, text)) {
        finish('开头与已有内容相同');
        return showPanel(state, '', text);
      }
    }
    // 按字素分割，保持组合音标、国旗和家庭表情完整。
    if (!whole && !Intl.Segmenter) return finish('当前浏览器不支持逐字输入，请改用整段填入');
    characters = whole ? [text] : Array.from(
      new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text), item => item.segment);
    step();
  }

  // 只接收这次快捷键产生的浏览器粘贴事件，不申请读取系统剪贴板的权限。
  function expectPaste(state) {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      release();
      notice('浏览器未提供粘贴内容，请按 Alt + Y 使用手动面板');
    }, 1500);
    function release() {
      controller.abort();
      clearTimeout(timeout);
      pasteOnce = null;
    }
    pasteOnce = { state, release };
    onLeave(state.editor?.body || state.field, controller.signal, release);
    window.addEventListener('pointerdown', release, { capture: true, signal: controller.signal });
  }

  function editingDraft() {
    return ui?.dialog.open && ui.source.matches(':focus');
  }

  function onPaste(event) {
    if (!event.isTrusted) return;
    if (editingDraft() && event.target === ui.host) {
      event.stopImmediatePropagation(); // 面板内保留浏览器自己的粘贴行为。
      return;
    }
    if (!pasteOnce) return;
    const { state, release } = pasteOnce;
    release();
    // 富文本里的 paste 可能落到光标所在的 <p> 或 <span>，keydown 则发给 body。
    const source = event.composedPath()[0];
    if (!event.cancelable || (state.editor?.body ? !state.editor.body.contains(source) : source !== state.field)) return;
    event.preventDefault(); // 由脚本写入一次，防止浏览器再插入一份。
    event.stopImmediatePropagation();
    typeText(state, event.clipboardData?.getData('text/plain') || '', true);
  }

  window.addEventListener('beforeinput', event => {
    if (event.isTrusted && event.inputType === 'insertFromPaste' && editingDraft() && event.target === ui.host) {
      event.stopImmediatePropagation();
    }
  }, true);

  function activate(fromClipboard) {
    if (stopTyping || ui?.dialog.open) return;
    stopSelecting?.();
    pasteOnce?.release();
    const state = snapshot(focusedField());
    if (!state) return;
    if (!ui.dialog.showModal) return notice('当前浏览器不支持对话框，请升级浏览器');
    if (fromClipboard) typeText(state);
    else showPanel(state);
  }

  // 有选区时按用户意图替换。恢复草稿时还要核对上次已写入的片段和光标位置。
  function sameBeginning(state, text) {
    if (!state || state.start !== state.end) return '';
    const draft = state.draft;
    if (draft?.written && draft.end === state.end) {
      const written = draft.text.slice(0, draft.written);
      if (text.startsWith(written) && state.value.slice(0, state.end).replace(/\r\n?/g, '\n').endsWith(written)) return written;
    }
    if (!state.editor || state.end !== state.value.length) return '';
    // 第一行尚未换行就中断时，已有内容也可能正好是待填入代码的开头。
    const prefix = state.value.replace(/\r\n?/g, '\n');
    return prefix.trim() && text.startsWith(prefix) ? prefix : '';
  }

  function updateDuplicateHint() {
    const prefix = sameBeginning(pending, ui.source.value);
    ui.duplicate.hidden = !prefix;
    ui.strip.hidden = prefix.length === ui.source.value.length;
    ui.hint.textContent = ui.strip.hidden ? '这段内容已经完整填入。' : '开头与已填入的内容相同。';
    ui.keep.checked = false;
  }

  function showPanel(state, message = '', text) {
    const { field, editor, start, end } = state;
    try {
      editor?.saveSelection?.();
    } catch (error) {
      return notice(editorMessage(error));
    }
    pending = state;
    if (text === undefined && drafts.has(field)) {
      state.draft = drafts.get(field);
      drafts.delete(field);
      text = state.draft.text;
      message = '已恢复上次未完成的草稿，请核对填入位置。';
    }
    const label = editor ? `第 ${state.value.slice(0, start).split('\n').length} 行` :
      field.getAttribute('aria-label') || field.placeholder || field.name || field.id;
    const kind = editor?.name || (field.type === 'textarea' ? '多行文本框' : '单行文本框');
    const position = start === end ? '从光标处插入' : '将替换选中文字';
    ui.target.textContent = [kind, label?.slice(0, 48), position].filter(Boolean).join(' · ');
    ui.bar.hidden = true;
    ui.interval.value = interval;
    ui.source.value = text ?? '';
    updateDuplicateHint();
    ui.error.textContent = message;
    ui.dialog.showModal();
    ui.source.focus();
  }

  function closePanel() {
    if (!pending) return;
    const { field, editor, type, value, start, end, direction } = pending;
    const sameSelection = !editor && field.selectionStart === start && field.selectionEnd === end;
    pending = null;
    ui.source.value = '';
    ui.dialog.close();
    try {
      editor?.restoreSelection?.();
    } catch (error) {
      notice(editorMessage(error));
      return false;
    }
    // 浏览器关闭模态框、还原焦点时可能重置选区。只在原框仍然有效时还原一次。
    if (sameSelection && focusedField() === field && editable(field) && field.type === type && field.value === value) {
      field.setSelectionRange(start, end, direction);
    }
    return true;
  }

  function startTyping(whole) {
    if (!pending || stopTyping) return;
    const state = pending;
    const text = ui.source.value;
    if (sameBeginning(state, text) && !ui.keep.checked) {
      ui.error.textContent = ui.strip.hidden ? '如需重复填入，请勾选「保留重复内容」。' : '请先去掉重复开头，或勾选「保留重复内容」。';
      return;
    }
    const delay = ui.interval.valueAsNumber;
    const error = validate(state, text);
    if (error) {
      ui.error.textContent = error;
      return;
    }
    if (!whole && (!Number.isInteger(delay) || delay < 20 || delay > 5000)) {
      ui.error.textContent = '间隔应为 20 到 5000 的整数，单位为毫秒。';
      return;
    }
    if (!whole) interval = delay;
    if (!closePanel()) {
      drafts.set(state.field, { text, written: 0, end: state.end });
      return;
    }
    typeText(state, text, whole, true);
  }

  // 用独立的样式范围隔开网页和面板。所有文字通过 textContent 或 value 写入。
  function createUI() {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    const add = (parent, tag, text = '') => {
      const node = document.createElement(tag);
      node.textContent = text;
      parent.append(node);
      return node;
    };
    add(root, 'style', `
      :host { all:initial !important; position:fixed !important; z-index:2147483647 !important; }
      * { box-sizing:border-box; }
      dialog, aside { font:14px/1.55 system-ui, sans-serif; color-scheme:light; direction:ltr;
        box-shadow:0 16px 56px #0c203533; border:1px solid #d6e1e6; }
      dialog { position:fixed; inset:0 16px 0 auto; margin:auto 0; width:min(440px,calc(100vw - 32px));
        max-height:92vh; padding:20px; border-radius:14px; color:#172f3b; background:white; }
      dialog::backdrop { background:#10243824; }
      header { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
      h2 { margin:0; font-size:20px; }
      nav { display:flex; margin-left:auto; gap:4px; }
      header button { color:#066d63; font-size:13px; padding:5px 6px; background:transparent; }
      header button:hover { background:#e5f4f0; }
      p { margin:5px 0 14px; color:#526874; overflow-wrap:anywhere; }
      textarea, input, button { font:inherit; color:inherit; border-radius:8px; }
      textarea, input { border:1px solid #b7c8d1; padding:9px; background:#fcfefe; }
      textarea { display:block; resize:vertical; width:100%; height:150px; margin:6px 0 14px; }
      .duplicate { padding:10px; margin-bottom:12px; background:#fff5d9; border-radius:8px; color:#724509; }
      .duplicate button { background:#f9e4ad; margin-top:6px; }
      .duplicate label { display:block; margin-top:6px; }
      .duplicate input { width:auto; margin:0 6px 0 0; vertical-align:middle; }
      input { width:90px; margin:0 6px; padding:5px 8px; }
      :focus-visible { outline:2px solid #08837c; outline-offset:2px; }
      footer { display:flex; justify-content:flex-end; gap:10px; margin-top:16px; flex-wrap:wrap; }
      button { cursor:pointer; padding:8px 14px; font-weight:600; border:0; background:#edf2f5; }
      button.primary { color:white; background:#066d63; }
      button:hover { filter:brightness(.93); }
      [role=alert]:not(:empty) { margin-top:10px; color:#a12d20; }
      aside { position:fixed; bottom:18px; right:18px; max-width:calc(100vw - 36px);
        padding:11px 15px; background:#142f3d; color:white; border:0; border-radius:12px; }
      aside.top { top:18px; bottom:auto; }
      aside button { color:#142f3d; margin-left:14px; padding:5px 10px; }
    `);
    const dialog = add(root, 'dialog');
    dialog.setAttribute('aria-label', '填入文字');
    const header = add(dialog, 'header');
    add(header, 'h2', '填入文字');
    const nav = add(header, 'nav');
    add(nav, 'button', '使用说明').addEventListener('click', () => openHelp(false));
    add(nav, 'button', '详细使用说明').addEventListener('click', () => openHelp(true));
    const target = add(dialog, 'p');
    const source = add(add(dialog, 'label', '要输入的文字'), 'textarea');
    source.autofocus = true;
    source.autocomplete = 'off';
    source.spellcheck = false;
    source.placeholder = '在这里粘贴或输入文字';
    source.addEventListener('input', () => {
      updateDuplicateHint();
      error.textContent = '';
    });
    const duplicate = add(dialog, 'div');
    duplicate.className = 'duplicate';
    const hint = add(duplicate, 'div');
    const strip = add(duplicate, 'button', '从待输入文字中去掉重复开头');
    const keepLabel = add(duplicate, 'label');
    const keep = add(keepLabel, 'input');
    keep.type = 'checkbox';
    keepLabel.append('保留重复内容');
    keep.addEventListener('change', () => { error.textContent = ''; });
    strip.addEventListener('click', () => {
      const prefix = sameBeginning(pending, source.value);
      if (!prefix || prefix === source.value) return;
      source.value = source.value.slice(prefix.length);
      updateDuplicateHint();
      error.textContent = '';
      source.focus();
      source.setSelectionRange(0, 0);
    });
    const speed = add(dialog, 'label', '每字间隔');
    const interval = add(speed, 'input');
    Object.assign(interval, { type: 'number', min: '20', max: '5000' });
    speed.append('毫秒');
    add(dialog, 'p', '长文可以整段填入。逐字输入时按 Esc 停止，已写入的内容会保留。');
    const error = add(dialog, 'div');
    error.setAttribute('role', 'alert');
    const footer = add(dialog, 'footer');
    add(footer, 'button', '取消').addEventListener('click', closePanel);
    add(footer, 'button', '整段填入').addEventListener('click', () => startTyping(true));
    const start = add(footer, 'button', '逐字输入');
    start.className = 'primary';
    start.addEventListener('click', () => startTyping(false));
    dialog.addEventListener('cancel', event => { event.preventDefault(); closePanel(); });
    for (const name of ['keydown', 'keyup', 'input', 'beforeinput', 'paste']) {
      dialog.addEventListener(name, event => event.stopPropagation());
    }
    const bar = add(root, 'aside');
    bar.setAttribute('role', 'status');
    bar.hidden = true;
    const message = add(bar, 'span', ' ');
    const stop = add(bar, 'button', '停止 Esc');
    stop.addEventListener('mousedown', event => event.preventDefault());
    stop.addEventListener('click', () => stopTyping?.('手动停止'));
    document.documentElement.append(host);
    return { host, dialog, target, source, interval, error, bar, message, stop, duplicate, hint, strip, keep };
  }

  // 只响应用户的快捷键。输入法组词期间不抢按键，普通 Ctrl + V 保持原样。
  function onKeyDown(event) {
    if (!event.isTrusted || event.isComposing) return;
    if (event.key === 'Escape' && stopSelecting) return stopSelecting();
    // 脚本管理器也可能在编辑器的子页面注入脚本。正文快捷键统一由外层处理。
    if (event.currentTarget === window && event.target === document.body &&
        window.frameElement?.matches(ueFrameSelector)) return;
    const pasteKey = (event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyV';
    if (ui?.dialog.open) {
      if (pasteKey && editingDraft()) event.stopImmediatePropagation();
      return;
    }
    if (!event.repeat) pasteOnce?.release();
    if (pasteKey && event.shiftKey) {
      const field = focusedField();
      const target = field instanceof HTMLIFrameElement ? field.contentDocument?.body : field;
      if (event.composedPath()[0] !== target || (!editorRoot(field) && !editable(field))) return;
      // 允许浏览器产生 paste，仅对本次快捷键拦住网页自定义的按键处理。
      event.stopImmediatePropagation();
      if (event.repeat || stopTyping) {
        event.preventDefault();
        return;
      }
      const state = snapshot(field);
      if (state) expectPaste(state);
      else event.preventDefault();
      return;
    }
    const hotkey = event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey &&
      (event.code === 'KeyV' || event.code === 'KeyY' || event.code === 'KeyC');
    if (hotkey) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (event.code === 'KeyC') copySelection();
      else activate(event.code === 'KeyV');
      return;
    }
    if (stopTyping) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        stopTyping('手动停止');
      } else if (!['Shift', 'Alt', 'Control', 'Meta'].includes(event.key)) {
        stopTyping('检测到按键');
      }
    }
  }

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('paste', onPaste, true);

  // 键盘和粘贴事件不会从 iframe 冒泡到父页面。兼顾已加载、异步创建和重载的答题框。
  function bindAnswer(frame) {
    if (!(frame instanceof HTMLIFrameElement) || !editorRoot(frame)) return;
    frame.contentWindow.addEventListener('keydown', onKeyDown, true);
    frame.contentWindow.addEventListener('paste', onPaste, true);
  }
  document.addEventListener('load', event => bindAnswer(event.target), true);
  document.querySelectorAll('iframe').forEach(bindAnswer);

  // 各框架内的编辑器都可用快捷键操作，扩展菜单只在顶层页面注册一次。
  if (window === window.top && typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('使用说明', () => openHelp(false));
    GM_registerMenuCommand('详细使用说明', () => openHelp(true));
    GM_registerMenuCommand('复制选中文字（Alt + C）', copySelection);
    GM_registerMenuCommand('手动逐字输入（Alt + Y）', () => activate(false));
  }
})();
