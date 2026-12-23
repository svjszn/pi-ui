# Pi UI

Use the Pi Extended logo header, prompt editor, progress display and context footer in stock Pi. The bottom left shows the current mode when Pi Modes is installed and stays empty otherwise. Other extension statuses and context usage appear on the right. Pi keeps control of authentication, tool execution, session history and model selection. This package adds no permission checks or planning mode.

On Pi 1.11.0 the package also styles the transcript, groups consecutive reads and searches, hides the startup resource list in fullscreen mode, and frames the native `/model`, `/login` and `/resume` screens. These features depend on private Pi interfaces. Other versions keep their native transcript and selectors. The startup picker (`pi -r`) opens before the extension loads.

## Installation

With Pi installed, run the following command.

~~~sh
pi install git:github.com/svjszn/pi-ui
~~~

Restart Pi or run `/reload`. To uninstall, run `pi remove git:github.com/svjszn/pi-ui`.

## Controls

- Use `/theme` or `/theme light` and `/color` or `/color green`. Appearance preferences are shared with Pi Extended under the active Pi profile.
- Pi UI displays the current reasoning level. Install Pi Efforts separately for `/effort` and the Shift+Left and Shift+Right shortcuts.
- Open `/config`, press Tab and search for `Tool output`. Choose Compact for grouped research or Full for expanded results. Click a group to view its calls. Ctrl+O toggles the current view.
- Use `/context`, `/stats` and `/status` for context, activity and session reports. On supported ChatGPT and Claude OAuth accounts, `/usage` requests usage limits from the provider when invoked.
- Escape and Shift+Tab keep Pi's bindings. Built-in commands remain available.

## Development

Use Node.js 22.19.0 or later. Pi loads the TypeScript entry point directly. The tests exercise the compiled output.

~~~sh
npm ci
npm run check
npm test
~~~
