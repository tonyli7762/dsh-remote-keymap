# PR 正文（复制到 awesome-dsh-plugin 的 PR 描述框）

## 标题

```
Add tonyli7762/dsh-remote-keymap
```

## 正文

```markdown
Adds `dsh-remote-keymap` — map a TV remote, gamepad or keypad to DeepSeek Harness actions.

**What it does**

Fifteen actions are mappable to any key: dictate, delete a character, delete a word, clear the draft, send, newline, copy the draft, focus the input, insert a snippet, move the cursor by a character or a word in either direction, and scroll the message area. Bindings live in the plugin's own settings panel, so switching remotes only means re-binding, not changing code.

Two key sources are supported. The browser can read key events directly — zero install, works on every platform. On Linux a local service (`remotekeyd`) reads evdev, which recovers keys the input method swallows (the browser only ever sees `Process/229`) and lets the direction keys drive system volume.

The voice key is a state machine, not a button: idle starts a recording, recording stops and transcribes, transcribing is skipped silently, and a failure retries the recording. It reads the official voice plugin's `[data-voice-activity]` phase instead of guessing at button labels.

**Entry checks**

- `package.json` declares the `dsh.bundle` manifest with `cordis.patch.yml` at the repository root.
- Published to npm as `dsh-remote-keymap`; `dist-tags.latest` is `0.3.5` and the tarball downloads.
- The repository is public and carries the `dsh-plugin` topic.
- `description.en` states only what the plugin does, with no numbers to check against the source.

Screenshots are declared in the plugin's own repository via `screenshots.json`, so they can be updated without a pull request here.
```
