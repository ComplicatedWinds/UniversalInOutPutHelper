# Universal In/Out-put Helper

[简体中文](./README.md) · **English**

[![Userscript version](https://img.shields.io/badge/Userscript-v1.2.3-087368?logo=tampermonkey&logoColor=white)](#updates)
[![View the JavaScript source](https://img.shields.io/badge/JavaScript-323330?logo=javascript&logoColor=F7DF1E)](./typewriter.user.js)
[![Report an issue on GitHub](https://img.shields.io/badge/GitHub-Issues-0969da?logo=github&logoColor=white)](https://github.com/ComplicatedWinds/UniversalInOutPutHelper/issues)
[![Personal use and local modification](https://img.shields.io/badge/License-Personal%20use-6e7781)](#license)

Copy a selection as plain text, or insert text and code into a web page. Fill an editable field all at once or type one character at a time at your preferred speed.

[**Install script**](https://raw.githubusercontent.com/ComplicatedWinds/UniversalInOutPutHelper/master/typewriter.user.js) · [Quick guide in Chinese](./QUICKSTART.md) · [Download demo](https://github.com/ComplicatedWinds/UniversalInOutPutHelper/archive/refs/heads/master.zip) · [Keyboard shortcuts](#keyboard-shortcuts) · [Screenshots](#screenshots)

> **Disclaimer**
>
> I used AI to help build this project from my requirements. Please excuse any inaccurate wording or rough edges.
>
> This project is for experimentation and reference only. Please use it responsibly and at your own risk. The author and the project accept no responsibility for problems arising from its use.
>
> If you find the script useful or like the work, please give the project a star on GitHub.

## Installation

Use this script only where userscripts are allowed. It can help when a page restricts regular copy or paste. Press **Alt + C** to temporarily enable text selection. Inserting text requires an editable field.

1. Install and enable a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/) or [ScriptCat](https://scriptcat.org/).
2. Select **Install script** at the top of this page. Confirm the installation or update in your manager, then reload the page where you want to use the script.
3. To try inserting text, click an editable field or code editor and press **Alt + Y**. Check the target at the top of the right-hand panel, then try a short sample.

If the install link opens the source code, check that the extension is enabled and your browser allows it to run userscripts. You can also copy the install link and use your manager’s option to install from a URL.

To try the script locally without an extension, select **Download demo**, extract the archive, and open [试用.html](./试用.html) in a browser. The demo loads `typewriter.user.js` from the same folder.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| **Alt + C** | Copy the selection as plain text. If selection is blocked, press once, drag to select, then press again. |
| **Alt + Y** | Open the panel to paste or type text, adjust the delay, and choose how to insert it. |
| **Ctrl + Shift + V** | Insert the clipboard text all at once, without formatting. |
| **Alt + V** | Read the clipboard and type its text one character at a time. If the read fails, the panel opens so you can paste manually. |
| **Esc** | Close the panel and discard the draft, or stop typing and keep the text already inserted. |
| **Ctrl + C / Ctrl + V** | Use the page’s regular copy and paste commands. The page’s restrictions still apply. |

The script’s controls are in Chinese. In the userscript manager’s menu or the top right of the panel, **使用说明** opens the [quick guide](./QUICKSTART.md) and **详细使用说明** opens the [Chinese README](./README.md). Choose **English** there to return to this page.

## Inserting text

The script supports text, search, and telephone fields, as well as multiline text areas. It can also insert code into CodeMirror 5, CodeMirror 6, Ace, and Monaco when it can access the editor on the page.

For a **Chaoxing (Xuexitong) answer** in a same-origin UEditor frame, click the editable area below the toolbar. Press **Ctrl + Shift + V** to insert plain text, **Alt + V** to type it gradually, or **Alt + Y** to open the panel. Check that the panel says “UEditor 答题框”. Select a passage first to replace just that passage. Switching questions stops typing.

If OCS opens its own dialog on every click, turn off “编辑时显示自定义编辑框” under “课程学习” in OCS. The helper updates the current editor without clicking Save or Submit. Try replacing a selection in [demo 04](./试用.html#ueditor_0).

New text replaces the selection. With no selection, it goes at the cursor. Single-line fields do not accept line breaks. In a code editor, use one cursor or one selection at a time.

- **整段填入** inserts all the text at once. Try this for long passages or multiline code. If only part of the text appears, try **逐字输入**.
- **逐字输入** types one character at a time. The default delay is 100 ms. Press **Alt + Y**, enter a whole number from 20 to 5000 in **每字间隔** (milliseconds per character), then select **逐字输入**. Reloading the page resets the delay.

**Stopping keeps the text already inserted.** In a regular text field, press **Ctrl + Z** to undo. If the page rejects text you entered through the panel or typing stops partway through, press **Alt + Y** in the original field to recover your draft. Canceling the panel or reloading the page or answer frame discards the corresponding draft. To keep a copy, select text in the panel and press **Ctrl + C** or **Alt + C**.

In some editors, autocomplete may appear or typing may stop at the end of the first line. Try **整段填入** if this happens. If the panel flags a matching prefix, select **从待输入文字中去掉重复开头** to continue where you left off. Check **保留重复内容** only if you want to insert the same text again. To replace the partial text instead, select it before inserting the full passage.

## Copying text

Use **Ctrl + C** as usual when it works. If the page blocks copying or adds extra text, keep the selection and press **Alt + C**. Read-only text fields also support copying. In a Chaoxing answer, **Alt + C** copies adjacent paragraphs with a single line break and preserves blank lines.

If you cannot select page text, click a blank spot in the page body, press **Alt + C**, drag to select, and press **Alt + C** again within 15 seconds. Copying, pressing **Esc**, switching windows, or waiting for the timeout restores the page. [Demo 01](./试用.html#sample) covers ordinary copying, blocked copying, and blocked selection.

If the extension cannot copy, the script tries the browser’s clipboard support. If that fails, it tells you to check the clipboard permissions.

Select text and press **Alt + C**, or choose **复制选中文字（Alt + C）** in the script menu. The script copies only plain text. An empty selection leaves your clipboard unchanged. The script skips password fields and does not extract text from images.

On the demo page, click **选中示例** (Select sample). Press **Ctrl + C** to see the message that regular copying was blocked. Keep the text selected and press **Alt + C**. Click **核对结果** (Check result) and press **Ctrl + V**. You should see `明月松间照，清泉石上流。`.

## Screenshots

| Userscript manager menu | Input panel |
| :---: | :---: |
| <img src="./imgs/1.png" alt="Help, copy, and input commands in the script menu" width="365"> | <img src="./imgs/2.png" alt="The target field, typing delay, and insertion options in the panel" width="320"> |

## Permissions and privacy

The script listens for shortcuts on HTTP and HTTPS pages. Only **Alt + V** requests direct read access to the clipboard. **Ctrl + Shift + V** uses the plain text supplied by the browser during that paste. The script writes to the clipboard only when you press **Alt + C** or choose the copy command.

The script uses extension menus and opens help pages in new tabs. It does not upload your text to GitHub. The destination page can read what you insert, so use the script only on trusted sites that allow assisted input.

## Updates

Your userscript manager checks for updates according to its settings. The update and download URLs point to the same script. No separate metadata file or GitHub Release is required.

To publish an update, increase `@version` in the [userscript header](./typewriter.user.js). Run the [configuration tool](./configure.cjs) with the current repository URL to sync the version badges in both READMEs. Push the changes to the same branch and keep `@name`, `@namespace`, and the script path unchanged. Documentation edits alone do not require a version bump.

## License

`bihongcue876` publishes this script under the [Personal Use and Local Modification License](./LICENSE). You may install and modify it locally for your own use and share links to the author's official releases. You need separate permission to distribute the original or a modified version, even for free.
