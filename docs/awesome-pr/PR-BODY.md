# PR 正文（复制到 awesome-dsh-plugin 的 PR 描述框）

## 标题

```
Add tonyli7762/dsh-remote-keymap
```

## 正文

```markdown
Adds `dsh-remote-keymap` — use your Google TV remote in the DeepSeek Harness web UI without touching the keyboard.

**What it does**

Bind the remote's keys to the four actions you actually use: **dictate, send, insert a newline, delete a character or word**. The plugin ships fifteen actions in total (clear the draft, copy it, focus the input, insert a snippet, move the cursor, scroll the message area), all rebindable from a settings panel with a *Learn* button, so no key codes have to be memorised.

Two key sources are supported. The browser can read key events directly — zero install, works on every platform. On Linux a local service (`remotekeyd`) reads evdev, which recovers keys the input method swallows (the browser only ever sees `Process/229`).

The voice key is a state machine, not a button: idle starts a recording, recording stops and transcribes, transcribing is skipped silently, and a failure retries the recording. It reads the official voice plugin's `[data-voice-activity]` phase instead of guessing at button labels.

**Entry checks**

- `package.json` declares the `dsh.bundle` manifest with `cordis.patch.yml` at the repository root.
- Published to npm as `dsh-remote-keymap`; `dist-tags.latest` is `0.3.5` and the tarball downloads.
- The repository is public and carries the `dsh-plugin` topic.
- `description.en` states only what the plugin does, with no numbers to check against the source.

Screenshots are declared in the plugin's own repository via `screenshots.json`, so they can be updated without a pull request here.
```
